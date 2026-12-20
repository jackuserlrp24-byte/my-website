import { createClient } from '@supabase/supabase-js';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { buildPatrolCard } from '@/lib/patrol-card';
import { pickDisplayName } from '@/lib/ingame-name';
import { isLoaButton, runLoaEnd } from '@/lib/loa-dm';
import { handleStaffLoaInteraction, isStaffLoaEndButton, runStaffLoaEnd } from '@/lib/staff-loa-interactions';

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

const API = 'https://discord.com/api/v10';

// Interaction types / callback types
const PING = 1;
const MESSAGE_COMPONENT = 3;
const PONG = 1;
const DEFERRED_UPDATE_MESSAGE = 6;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const hexToBytes = (hex: string) => Uint8Array.from(hex.match(/.{1,2}/g)!.map((b) => parseInt(b, 16)));

// Web Crypto (crypto.subtle) Ed25519 verify: native in Workers, well under 5ms. The public key is imported once
// per isolate and reused, so a click only pays for the verify itself.
let publicKey: Promise<CryptoKey> | null = null;
const getPublicKey = (pub: string) =>
  (publicKey ??= crypto.subtle.importKey('raw', hexToBytes(pub), { name: 'Ed25519' }, false, ['verify']).catch((e) => {
    publicKey = null; // do not cache a failure
    throw e;
  }));

async function verifyDiscordRequest(req: Request, rawBody: string): Promise<boolean> {
  const sig = req.headers.get('x-signature-ed25519');
  const ts = req.headers.get('x-signature-timestamp');
  const pub = process.env.DISCORD_PUBLIC_KEY;
  if (!sig || !ts || !pub) return false;
  try {
    return await crypto.subtle.verify('Ed25519', await getPublicKey(pub), hexToBytes(sig), new TextEncoder().encode(ts + rawBody));
  } catch (e) {
    console.error('Signature verification error:', e);
    return false;
  }
}

/**
 * Keep the Worker alive until `work` finishes, AFTER the HTTP response has gone out (ctx.waitUntil, via OpenNext).
 * Synchronous on purpose: nothing here is awaited before the caller returns its response.
 */
function runInBackground(work: Promise<unknown>) {
  const safe = work.catch((e) => console.error('Patrol interaction background job failed:', e));
  try {
    getCloudflareContext().ctx.waitUntil(safe);
  } catch (e) {
    // Not running on Workers (e.g. local `next dev` without the Cloudflare dev shim): let the promise run on its own.
    console.error('waitUntil unavailable, running without it:', e);
  }
}

const EPHEMERAL = 64;

/** Private reply, only the person who clicked sees it. Allowed after a type-6 deferred update. */
async function tellUser(appId: string, token: string, content: string) {
  try {
    const res = await fetch(`${API}/webhooks/${appId}/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, flags: EPHEMERAL, allowed_mentions: { parse: [] } }),
    });
    if (!res.ok) console.error('Ephemeral follow-up failed:', res.status, await res.text().catch(() => ''));
  } catch (e) {
    console.error('Ephemeral follow-up error:', e);
  }
}

async function updatePatrolCard(interaction: any) {
  const appId: string = interaction.application_id;
  const token: string = interaction.token;
  try {
    await doUpdate(interaction, appId, token);
  } catch (e) {
    console.error('Patrol button update crashed:', e);
    await tellUser(appId, token, "Something went wrong updating the patrol card, so your booking was **not** saved. Please try again.");
  }
}

async function doUpdate(interaction: any, appId: string, token: string) {
  const messageId: string | undefined = interaction.message?.id;
  const customId: string = interaction.data.custom_id;

  // Who clicked: the Discord identity Discord itself puts on the interaction (there is no separate link table).
  const userId: string | undefined = interaction.member?.user?.id ?? interaction.user?.id;
  const label = pickDisplayName(interaction.member ?? { user: interaction.user });
  if (!userId || !label) {
    console.error('Patrol button: could not work out who clicked', { userId, hasMember: !!interaction.member });
    await tellUser(appId, token, "I couldn't work out who you are from Discord, so nothing was changed. Please try again, or book on through the portal.");
    return;
  }
  const mine = (entry: string) => entry === label;

  // 1) Find the patrol
  const { data: patrol, error } = await supabase
    .from('patrols')
    .select('id, title, date, time, description, image_url, attending, unattending')
    .eq('discord_message_id', messageId)
    .maybeSingle();
  if (error) {
    console.error('Patrol lookup failed:', error.message);
    await tellUser(appId, token, 'I could not load this patrol from the database, so nothing was changed. Please try again in a moment.');
    return;
  }
  if (!patrol) {
    console.error(`Patrol lookup: no patrol with discord_message_id ${messageId}`);
    await tellUser(appId, token, "This patrol message isn't linked to a patrol in the portal database (it may have been deleted or re-posted), so nothing was changed. Ask staff to post it again.");
    return;
  }

  // 2) Save the booking. AWAITED, and the roster used to rebuild the card is the row the database sent back,
  //    so the card can never show something that was not actually saved.
  const attending: string[] = (patrol.attending ?? []).filter((e: string) => !mine(e));
  const unattending: string[] = (patrol.unattending ?? []).filter((e: string) => !mine(e));
  if (customId === 'patrol_book_on') attending.push(label);
  else if (customId === 'patrol_not_attending') unattending.push(label);
  else return;

  const { data: saved, error: upErr } = await supabase
    .from('patrols')
    .update({ attending, unattending })
    .eq('id', patrol.id)
    .select('attending, unattending')
    .maybeSingle();
  if (upErr || !saved) {
    console.error('Patrol attendance update failed:', upErr?.message ?? 'no row returned');
    await tellUser(appId, token, 'I could not save your response, so the patrol card was **not** changed. Please try again.');
    return;
  }
  const roster = {
    attending: (saved.attending ?? []) as string[],
    unattending: (saved.unattending ?? []) as string[],
  };

  // 3) Rebuild the embed card from the saved roster and PATCH @original (never re-pings @everyone)
  const patchUrl = `${API}/webhooks/${appId}/${token}/messages/@original`;
  const isTest = /^\[test\]/i.test(patrol.title ?? '');
  const card = await buildPatrolCard({
    title: patrol.title ?? '',
    date: patrol.date ?? '',
    time: patrol.time ?? '',
    description: patrol.description,
    imageUrl: patrol.image_url,
    attending: roster.attending,
    unattending: roster.unattending,
    mentionEveryone: !isTest,
    isTest,
  });
  const res = await fetch(patchUrl, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ embeds: card.embeds, components: card.components, allowed_mentions: { parse: [] } }),
  });
  if (res.status !== 200) {
    console.error('Discord rejected patrol embed PATCH:', res.status, await res.text().catch(() => '<unreadable body>'));
    await tellUser(appId, token, 'Your response was saved, but Discord would not update the card. Staff can see it in the portal.');
  }
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (!(await verifyDiscordRequest(request, raw))) return new Response('Bad request signature', { status: 401 });

  const interaction = JSON.parse(raw);
  if (interaction.type === PING) return json({ type: PONG });

  if (interaction.type === MESSAGE_COMPONENT) {
    const id = interaction.data?.custom_id;
    if (isStaffLoaEndButton(id)) {
      runInBackground(runStaffLoaEnd(interaction));
      return json({ type: DEFERRED_UPDATE_MESSAGE });
    }
    if (typeof id === 'string' && id.startsWith('staffloa:')) {
      // Accept / Decline on a staff LOA request (also DMs the member the outcome).
      const staffLoa = await handleStaffLoaInteraction(interaction, runInBackground);
      if (staffLoa) return json(staffLoa);
    }
    if (isLoaButton(id)) {
      // End / Cancel LOA button on the bot's DM: answer Discord now, do the work after (same pattern as the patrol buttons).
      runInBackground(runLoaEnd(interaction));
      return json({ type: DEFERRED_UPDATE_MESSAGE });
    }
    if (id === 'patrol_book_on' || id === 'patrol_not_attending') {
      // All the slow work (database, Discord PATCH) starts here but is NOT awaited: waitUntil keeps the Worker alive
      // after the response below is sent, so Discord gets { type: 6 } immediately.
      runInBackground(updatePatrolCard(interaction));
    }
    return json({ type: DEFERRED_UPDATE_MESSAGE });
  }
  return new Response('Unhandled interaction type', { status: 400 });
}
