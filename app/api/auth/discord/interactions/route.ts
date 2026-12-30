import { NextResponse, after } from 'next/server';
import { verifyKey } from 'discord-interactions';
import { createClient } from '@supabase/supabase-js';
import { canReviewRoleRequests, supabaseAdmin } from '@/lib/portal';
import { isLasSenior } from '@/lib/las-training';
import { TRAININGS_CHANNEL_ID, editMessage, getGuildMember, sendDm } from '@/lib/discord';
import { reviewRoleRequest } from '@/lib/role-requests';
import { reviewAppeal } from '@/lib/appeals';
import { cantMakeRow, leftPickerComponents, roleRequestPayload, trainingDmPayload, trainingPayload } from '@/lib/embeds';
import { bookOnTraining, cantMakeTraining } from '@/lib/training-attend';
import { CIV_APPLY_PREFIX, civApplyWelcomePayload } from '@/lib/civ-application';
import { isLoaButton, runLoaEnd } from '@/lib/loa-dm';
import { handleStaffLoaInteraction, isStaffLoaEndButton, runStaffLoaEnd } from '@/lib/staff-loa-interactions';
import { bookingsClosed } from '@/lib/patrol-embed';
import { closePatrolBookings } from '@/lib/patrol-close';
import { handleDevTodo } from '@/lib/dev-todo-interactions';
import type { Division } from '@/lib/portal-types';
import type { Training } from '@/lib/portal-types';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
const DISCORD_GUILD_ID = process.env.DISCORD_GUILD_ID;
const DISCORD_PUBLIC_KEY = process.env.DISCORD_PUBLIC_KEY;

type Interaction = {
  application_id?: string;
  token?: string;
  member?: { roles?: string[]; nick?: string; user?: { id?: string; username?: string; global_name?: string } };
  message?: { id?: string; embeds?: Record<string, unknown>[] };
};


/**
 * Run work AFTER Discord has been answered (Discord gives us 3 seconds). On Cloudflare the worker is killed as soon as
 * the response is sent unless the work is registered with ctx.waitUntil, so use that directly when it exists and only
 * fall back to Next's after() elsewhere (Vercel / local).
 */
function defer(task: () => Promise<void>) {
  const run = async () => {
    try {
      await task();
    } catch (e) {
      console.error('Deferred interaction task failed:', e);
    }
  };
  try {
    const cf = (globalThis as Record<symbol, unknown>)[Symbol.for('__cloudflare-context__')] as
      | { ctx?: { waitUntil?: (p: Promise<unknown>) => void } }
      | undefined;
    if (cf?.ctx?.waitUntil) {
      cf.ctx.waitUntil(run());
      return;
    }
  } catch {}
  after(run);
}

const reply = (content: string) => NextResponse.json({ type: 4, data: { content, flags: 64 } });

async function handleTrainingButton(body: Interaction, customId: string, userName: string, discordId: string) {
  // "Can't Make It" now lives on the private confirmation / DM (custom_id carries the training id).
  // Old public posts without the id still work and are found by their message id.
  const trainingIdFromButton = customId.startsWith('training_cant_make_it:') ? customId.split(':')[1] : null;
  const { data } = trainingIdFromButton
    ? await supabaseAdmin.from('trainings').select('*').eq('id', trainingIdFromButton).maybeSingle()
    : await supabaseAdmin.from('trainings').select('*').eq('discord_message_id', body.message?.id).maybeSingle();
  if (!data) return reply('Error: Could not locate active training record for this message.');

  if (customId.startsWith('training_cant_make_it') || customId === 'training_not_attending') {
    const out = await cantMakeTraining(data as Training, userName, discordId);
    if (out.status === 'already') return reply("You're already marked as unable to make this training.");
    if (out.status !== 'removed') return reply(out.message);

    // Pressed from the DM / private confirmation: update the public roster post and strip the button here.
    if (trainingIdFromButton) {
      const t = out.training;
      let divTitle: string | null = null;
      if (t.division_id) {
        const { data: div } = await supabaseAdmin.from('divisions').select('name').eq('id', t.division_id).maybeSingle();
        divTitle = div?.name ?? null;
      }
      if (t.discord_message_id) {
        await editMessage(t.discord_channel_id || TRAININGS_CHANNEL_ID, t.discord_message_id, trainingPayload(t, divTitle));
      }
      return NextResponse.json({
        type: 7,
        data: { content: `You've been taken off **${t.id}** - ${t.title}.`, components: [] },
      });
    }

    let name: string | null = null;
    if (out.training.division_id) {
      const { data: div } = await supabaseAdmin.from('divisions').select('name').eq('id', out.training.division_id).maybeSingle();
      name = div?.name ?? null;
    }
    return NextResponse.json({ type: 7, data: trainingPayload(out.training, name) });
  }

  // Role check uses the roles Discord sends with the click, so it is always live.
  const result = await bookOnTraining(data as Training, userName, body.member?.roles ?? [], discordId);
  if (result.status === 'already') {
    // Already booked: show the Can't Make It button privately (it is not on the public post).
    return NextResponse.json({
      type: 4,
      data: { content: 'You are already booked on this training.', flags: 64, components: [cantMakeRow(result.training.id)] },
    });
  }
  if (result.status !== 'booked') return reply(result.message);

  const training = result.training;
  let divName: string | null = null;
  if (training.division_id) {
    const { data: div } = await supabaseAdmin.from('divisions').select('name').eq('id', training.division_id).maybeSingle();
    divName = div?.name ?? null;
  }

  // Answer Discord straight away (3s limit), then DM + confirm privately.
  defer(async () => {
    const sent = await sendDm(discordId, trainingDmPayload(training, divName));
    if (body.application_id && body.token) {
      await fetch(`https://discord.com/api/v10/webhooks/${body.application_id}/${body.token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flags: 64,
          content: sent
            ? "You're booked on. I've DMed you the details and which VC to wait in."
            : "You're booked on, but I couldn't DM you. Turn on DMs from server members so you get the details.",
          components: [cantMakeRow(training.id)],
        }),
      }).catch(() => {});
    }
  });

  return NextResponse.json({ type: 7, data: trainingPayload(training, divName) });
}

/**
 * The instructor's "did anyone leave?" DM: Yes -> pick who left (their record for this training is removed),
 * No / Done -> finish. Names are looked up after we acknowledge the click (Discord's 3 second limit).
 */
async function handleTrainingLeft(body: Interaction & { data?: { values?: string[] } }, customId: string) {
  const [action, trainingId] = customId.split(':');
  const { data } = await supabaseAdmin.from('trainings').select('*').eq('id', trainingId).maybeSingle();
  if (!data) return reply('Could not find that training.');
  const t = data as Training;

  if (action === 'training_left_no') {
    return NextResponse.json({
      type: 7,
      data: { content: `Thanks - **${t.id}** is complete and nobody was removed from the training records.`, embeds: [], components: [] },
    });
  }
  if (action === 'training_left_done') {
    const n = (t.left_ids ?? []).length;
    return NextResponse.json({
      type: 7,
      data: {
        content: n
          ? `Thanks - **${t.id}** is complete. ${n} ${n === 1 ? 'person was' : 'people were'} removed from the training records.`
          : `Thanks - **${t.id}** is complete and nobody was removed from the training records.`,
        embeds: [],
        components: [],
      },
    });
  }

  // training_left_yes / training_left_select
  const picked =
    action === 'training_left_select'
      ? (body.data?.values ?? []).filter((id) => (t.attending_ids ?? []).includes(id))
      : [];

  defer(async () => {
    const removedNames: string[] = [];
    if (picked.length) {
      const names = await Promise.all(picked.map(async (id) => (await getGuildMember(id))?.name ?? `<@${id}>`));
      removedNames.push(...names);
      await supabaseAdmin.from('met_training_records').delete().eq('training_id', t.id).in('target_discord_id', picked);
      const left = Array.from(new Set([...(t.left_ids ?? []), ...picked]));
      await supabaseAdmin.from('trainings').update({ left_ids: left }).eq('id', t.id);
      t.left_ids = left;
    }

    const stillIn = (t.attending_ids ?? []).filter((id) => !(t.left_ids ?? []).includes(id)).slice(0, 100);
    const people = await Promise.all(
      stillIn.map(async (id) => {
        const m = await getGuildMember(id);
        return { id, label: m?.name || m?.username || id };
      })
    );

    const head = removedNames.length
      ? `Removed **${t.id}** from the record of: ${removedNames.join(', ')}.\n\n`
      : '';
    await editOriginal(body, {
      content: people.length
        ? `${head}Select everyone who left during **${t.id}**. **${t.id}** will be removed from their training record. Press Done when finished.`
        : `${head}There is no one left to remove. **${t.id}** is complete.`,
      embeds: [],
      components: people.length
        ? leftPickerComponents(t.id, people)
        : [],
    });
  });

  return NextResponse.json({ type: 6 });
}

function handleRoleRequestButton(body: Interaction, customId: string) {
  const roles = body.member?.roles ?? [];
  if (!canReviewRoleRequests(roles) && !isLasSenior(roles)) {
    return reply('Only Silver or Gold Command can approve or deny role requests.');
  }

  const [action, id] = customId.split(':');
  const reviewer = body.member?.nick || body.member?.user?.global_name || body.member?.user?.username || 'Gold Command';

  // Approving gives the role and DMs the person, which can take longer than Discord's 3 seconds. If we make
  // Discord wait, the button shows "This interaction failed" even though it worked. So answer straight away
  // (deferred update) and do the work in the background, then edit the request message.
  defer(async () => {
    const result = await reviewRoleRequest(id, action === 'rolereq_approve', { id: body.member?.user?.id ?? '', name: reviewer, roles });
    if (!result.ok) return followUp(body, result.message);
    await editOriginal(body, roleRequestPayload(result.row, result.label, false));
  });
  return NextResponse.json({ type: 6 });
}

// ---- Ban appeal tickets ----
const reviewerName = (b: Interaction) => b.member?.nick || b.member?.user?.global_name || b.member?.user?.username || 'Staff';

async function editOriginal(body: Interaction, payload: object) {
  if (!body.application_id || !body.token) return;
  await fetch(`https://discord.com/api/v10/webhooks/${body.application_id}/${body.token}/messages/@original`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

async function followUp(body: Interaction, content: string) {
  if (!body.application_id || !body.token) return;
  await fetch(`https://discord.com/api/v10/webhooks/${body.application_id}/${body.token}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flags: 64, content }),
  }).catch(() => {});
}

/** Runs after we have already answered Discord (deferred), because unbanning + DMing can take longer than 3 seconds. */
function finishAppeal(body: Interaction, id: string, accept: boolean, note: string) {
  defer(async () => {
    const result = await reviewAppeal(id, accept, reviewerName(body), note);
    if (!result.ok) return followUp(body, result.message);

    const embeds = [
      ...(body.message?.embeds ?? []),
      {
        title: accept ? 'APPEAL ACCEPTED' : 'APPEAL DENIED',
        color: accept ? 5763719 : 15548997,
        description: `${accept ? 'Accepted' : 'Denied'} by **${reviewerName(body)}**.${note ? `\n**Note:** ${note.slice(0, 800)}` : ''}\n${result.summary}`,
        timestamp: new Date().toISOString(),
      },
    ];
    await editOriginal(body, { embeds, components: [] });
  });
  return NextResponse.json({ type: 6 }); // deferred update - buttons stay until the work is done
}

function handleAppealButton(body: Interaction, customId: string) {
  if (!canReviewRoleRequests(body.member?.roles ?? [])) {
    return reply('Only Gold Command and management can decide ban appeals.');
  }
  const [action, id] = customId.split(':');
  if (!id) return reply('Invalid appeal button.');

  if (action === 'appeal_accept' || action === 'appeal_deny') {
    const accept = action === 'appeal_accept';
    // Optional reason - if it is left empty nothing is shown to the player.
    return NextResponse.json({
      type: 9,
      data: {
        custom_id: `${accept ? 'appeal_acceptmodal' : 'appeal_denymodal'}:${id}`,
        title: accept ? 'Accept appeal' : 'Deny appeal',
        components: [
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: 'note',
                label: 'Reason (optional)',
                style: 2,
                max_length: 800,
                required: false,
                placeholder: 'Leave empty to send no reason to the player',
              },
            ],
          },
        ],
      },
    });
  }
  return reply('Unknown appeal action.');
}

function handleAppealModal(body: Interaction & { data?: { custom_id?: string; components?: { components?: { custom_id?: string; value?: string }[] }[] } }) {
  if (!canReviewRoleRequests(body.member?.roles ?? [])) {
    return reply('Only Gold Command and management can decide ban appeals.');
  }
  const id = body.data?.custom_id?.split(':')[1];
  const note = body.data?.components?.flatMap((r) => r.components ?? []).find((c) => c.custom_id === 'note')?.value?.trim() ?? '';
  if (!id) return reply('Invalid appeal form.');
  return finishAppeal(body, id, body.data?.custom_id?.startsWith('appeal_acceptmodal:') ?? false, note);
}

type PatrolOutcome = { error: string } | { embed: Record<string, unknown> };

/** Patrol Book On / Not Attending: saves the roster and builds the updated embed. Returns either an error message or the new embed. */
async function computePatrol(body: Interaction, customId: string, userNameLookup: Promise<string>, table: string, recordLabel: string): Promise<PatrolOutcome> {
  const messageId = body.message?.id;
  // Name lookup and patrol lookup run side by side.
  const [{ data: patrol }, userName] = await Promise.all([
    supabase.from(table).select('*').eq('discord_message_id', messageId).maybeSingle(),
    userNameLookup,
  ]);
  if (!patrol) return { error: `Error: Could not locate active ${recordLabel} record for this message.` };

  // Bookings shut 5 minutes before the patrol starts: nobody can book on OR mark not attending after that.
  // The check runs here on the server, so it holds even if the buttons have not been greyed out yet.
  if (table === 'patrols' && bookingsClosed(patrol)) {
    defer(() => closePatrolBookings(patrol.id)); // grey the buttons out on the post
    return { error: 'Bookings for this patrol are closed. They close 5 minutes before the patrol starts.' };
  }

  let attending: string[] = patrol.attending || [];
  let unattending: string[] = patrol.unattending || [];
  attending = attending.filter((n: string) => n !== userName);
  unattending = unattending.filter((n: string) => n !== userName);

  if (customId.endsWith('_book_on')) attending.push(userName);
  else unattending.push(userName);

  const { error } = await supabase.from(table).update({ attending, unattending }).eq('id', patrol.id);
  if (error) {
    console.error('Patrol save failed:', error.message);
    return { error: 'Could not save that. Please try again.' };
  }

  // The roster fields are code blocks (that is the dark "box"), and their names start with a custom icon,
  // e.g. "<:booked:123> Booked On (0)". So match with includes() (NOT startsWith) and keep the icon prefix.
  const MAX_NAMES = 20;
  const existing = (body.message?.embeds?.[0]?.fields ?? []) as { name: string; value: string }[];
  const boxed = existing.some((f) => f.name.includes('Booked On') && f.value.startsWith('```'));
  const fence = (text: string) => (boxed ? '```\n' + text + '\n```' : text);
  const rosterBody = (names: string[], empty: string) => {
    if (!names.length) return fence(empty);
    const lines: string[] = [];
    let size = 0;
    for (const n of names.slice(0, MAX_NAMES)) {
      const line = `\u2022 ${n}`.slice(0, 60);
      if (size + line.length + 1 > 900) break;
      lines.push(line);
      size += line.length + 1;
    }
    if (lines.length < names.length) lines.push(`\u2026and ${names.length - lines.length} more`);
    return fence(lines.join('\n'));
  };
  const withCount = (name: string, label: string, count: number) =>
    name.replace(new RegExp(`${label}\\s*\\(\\d+\\)`), `${label} (${count})`);

  const embed = (body.message?.embeds?.[0] || {}) as { color?: number; fields?: { name: string; value: string; inline?: boolean }[] };
  embed.color = 0x23a55a; // always green - the side bar never changes colour
  if (embed.fields) {
    embed.fields = embed.fields.map((field) => {
      if (field.name.includes('Booked On')) {
        return { name: withCount(field.name, 'Booked On', attending.length), value: rosterBody(attending, 'No one booked on yet.'), inline: true };
      }
      if (field.name.includes('Not Attending')) {
        return { name: withCount(field.name, 'Not Attending', unattending.length), value: rosterBody(unattending, 'No one marked absent.'), inline: true };
      }
      return field;
    });
  }
  return { embed };
}

export const dynamic = 'force-dynamic';

/** Open this URL in a browser to check the endpoint is live and the settings it needs are present (no secrets are shown). */
export async function GET() {
  return NextResponse.json({
    ok: true,
    endpoint: 'discord-interactions',
    publicKeySet: !!DISCORD_PUBLIC_KEY,
    botTokenSet: !!DISCORD_BOT_TOKEN,
    guildIdSet: !!DISCORD_GUILD_ID,
    supabaseUrlSet: !!process.env.NEXT_PUBLIC_SUPABASE_URL,
    supabaseServiceKeySet: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    time: new Date().toISOString(),
  });
}

export async function POST(request: Request) {
  const t0 = Date.now();
  try {
    const signature = request.headers.get('x-signature-ed25519');
    const timestamp = request.headers.get('x-signature-timestamp');
    const rawBody = await request.text();

    if (!signature || !timestamp || !DISCORD_PUBLIC_KEY) {
      return new Response('Bad request signature', { status: 401 });
    }

    const isValidRequest = await verifyKey(
      rawBody,
      signature,
      timestamp,
      DISCORD_PUBLIC_KEY
    );

    console.log(`[interactions] signature checked in ${Date.now() - t0}ms, valid=${isValidRequest}`);
    if (!isValidRequest) {
      return new Response('Invalid request signature', { status: 401 });
    }

    const body = JSON.parse(rawBody);
    console.log('[interactions] received type', body.type, body.data?.custom_id ?? '');

    if (body.type === 1) {
      return NextResponse.json({ type: 1 });
    }

    if ((body.type === 3 || body.type === 5) && body.data?.custom_id?.startsWith('devtodo_')) {
      return handleDevTodo(body, defer);
    }

    if (body.type === 3) {
      const customId = body.data?.custom_id;
      if (customId?.startsWith(CIV_APPLY_PREFIX)) {
        const { data: div } = await supabaseAdmin.from('divisions').select('*').eq('id', customId.slice(CIV_APPLY_PREFIX.length)).maybeSingle();
        if (!div) return reply('That application could not be found. It may have been removed.');
        return NextResponse.json({ type: 4, data: civApplyWelcomePayload(div as Division) });
      }
      if (customId?.startsWith('rolereq_')) {
        return handleRoleRequestButton(body, customId);
      }
      if (customId?.startsWith('appeal_')) {
        return handleAppealButton(body, customId);
      }
      if (customId?.startsWith('training_left_')) {
        return handleTrainingLeft(body, customId);
      }
      if (isStaffLoaEndButton(customId)) {
        defer(async () => {
          await runStaffLoaEnd(body);
        });
        return NextResponse.json({ type: 6 });
      }
      if (customId?.startsWith('staffloa:')) {
        // Accept / Decline on a staff LOA request (also DMs the member the outcome).
        const staffLoa = await handleStaffLoaInteraction(body, (work) => defer(async () => { await work; }));
        if (staffLoa) return NextResponse.json(staffLoa);
      }
      if (isLoaButton(customId)) {
        // End / Cancel LOA button on the bot's DM: answer Discord now, finish in the background.
        defer(async () => {
          await runLoaEnd(body);
        });
        return NextResponse.json({ type: 6 });
      }
      const BUTTON_IDS = ['patrol_book_on', 'patrol_not_attending', 'training_attend', 'training_book_on', 'training_not_attending', 'training_cant_make_it'];
      if (!customId || !(BUTTON_IDS.includes(customId) || customId.startsWith('training_cant_make_it:'))) {
        console.error('[interactions] unknown button id:', customId, 'message:', body.message?.id);
        const isLoa = !!customId && /loa/i.test(customId);
        return NextResponse.json({
          type: 4,
          data: {
            content: isLoa
              ? `Unknown action (button id: \`${customId}\`). LOAs are now approved or declined automatically when they are submitted on the portal, so this looks like a button from an older LOA message that is no longer handled.`
              : `Unknown action (button id: \`${customId ?? 'none'}\`).`,
            flags: 64,
          },
        });
      }

      // Patrol and training posts share the same roster buttons; only the table differs.
      const table = customId.startsWith('training_') ? 'trainings' : 'patrols';
      const recordLabel = table === 'trainings' ? 'training' : 'patrol';

      const member = body.member;
      const discordUser = member?.user || body.user;
      const discordId = discordUser?.id;

      if (!discordId) {
        return NextResponse.json({ type: 4, data: { content: 'Could not resolve Discord ID.', flags: 64 } });
      }

      const resolveUserName = async (): Promise<string> => {
        // Prioritize Discord Guild Nickname
        let userName = member?.nick || discordUser?.global_name || discordUser?.username;

        if (!member?.nick) {
          const { data: whitelistRecord } = await supabase
            .from('user_whitelists')
            .select('collar_number, rp_name, forename, surname')
            .eq('discord_id', discordId)
            .maybeSingle();

          if (whitelistRecord) {
            const collar = whitelistRecord.collar_number ? `[${whitelistRecord.collar_number}] ` : '';
            const name = whitelistRecord.rp_name || `${whitelistRecord.forename} ${whitelistRecord.surname}`;
            userName = `${collar}${name}`;
          } else if (DISCORD_BOT_TOKEN && DISCORD_GUILD_ID) {
            try {
              const memberRes = await fetch(`https://discord.com/api/v10/guilds/${DISCORD_GUILD_ID}/members/${discordId}`, {
                headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` }
              });
              if (memberRes.ok) {
                const memberData = await memberRes.json();
                if (memberData.nick) {
                  userName = memberData.nick;
                }
              }
            } catch (e) {
              console.error('Failed to fetch guild member nickname:', e);
            }
          }
        }
        return userName as string;
      };

      if (table === 'trainings') {
        return handleTrainingButton(body, customId, await resolveUserName(), discordId);
      }

      // Patrols: do the work inside the 3 second window and answer with the updated post (type 7). If it is slow,
      // answer Discord first (type 6) and finish in the background instead.
      const job: Promise<PatrolOutcome> = computePatrol(body, customId, resolveUserName(), table, recordLabel).catch((e) => {
        console.error('Patrol button failed:', e);
        return { error: 'Something went wrong saving that. Please try again.' };
      });
      const quick = await Promise.race([job, new Promise<null>((r) => setTimeout(() => r(null), 2200))]);
      if (quick) {
        console.log(`[interactions] patrol answered inline after ${Date.now() - t0}ms`);
        if ('error' in quick) return reply(quick.error);
        return NextResponse.json({ type: 7, data: { embeds: [quick.embed] } });
      }
      defer(async () => {
        const out = await job;
        if ('error' in out) await followUp(body, out.error);
        else await editOriginal(body, { embeds: [out.embed] });
      });
      console.log(`[interactions] patrol slow, deferred after ${Date.now() - t0}ms`);
      return NextResponse.json({ type: 6 });
    }

    // Modal submit (deny reason)
    if (body.type === 5 && (String(body.data?.custom_id ?? '').startsWith('appeal_denymodal:') || String(body.data?.custom_id ?? '').startsWith('appeal_acceptmodal:'))) {
      return handleAppealModal(body);
    }

    return NextResponse.json({ error: 'Invalid interaction type' }, { status: 400 });
  } catch (err) {
    console.error('Interaction verification error:', err);
    // Answer Discord with a visible message instead of a 500 (a 500 just shows "This interaction failed").
    return NextResponse.json({ type: 4, data: { content: 'Something went wrong handling that button. Please try again.', flags: 64 } });
  }
}