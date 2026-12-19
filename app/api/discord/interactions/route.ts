import { createClient } from '@supabase/supabase-js';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { buildPatrolCard } from '@/lib/patrol-card';
import { buildPatrolV2Message, IS_COMPONENTS_V2 } from '@/lib/patrol-v2';
import { pickDisplayName } from '@/lib/ingame-name';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const API = 'https://discord.com';

const PING = 1;
const MESSAGE_COMPONENT = 3;
const PONG = 1;
const DEFERRED_UPDATE_MESSAGE = 6;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const hexToBytes = (hex: string) =>
  Uint8Array.from(hex.match(/.{1,2}/g)!.map((b) => parseInt(b, 16)));

let publicKey: Promise<CryptoKey> | null = null;
const getPublicKey = (pub: string) =>
  (publicKey ??= crypto.subtle
    .importKey('raw', hexToBytes(pub), { name: 'Ed25519' }, false, ['verify'])
    .catch((e) => {
      publicKey = null;
      throw e;
    }));

async function verifyDiscordRequest(req: Request, rawBody: string): Promise<boolean> {
  const sig = req.headers.get('x-signature-ed25519');
  const ts = req.headers.get('x-signature-timestamp');
  const pub = process.env.DISCORD_PUBLIC_KEY;
  if (!sig || !ts || !pub) return false;
  try {
    return await crypto.subtle.verify(
      'Ed25519',
      await getPublicKey(pub),
      hexToBytes(sig),
      new TextEncoder().encode(ts + rawBody)
    );
  } catch (e) {
    console.error('Signature verification error:', e);
    return false;
  }
}

function runInBackground(work: Promise<unknown>) {
  const safe = work.catch((e) => console.error('Patrol interaction background job failed:', e));
  try {
    getCloudflareContext().ctx.waitUntil(safe);
  } catch (e) {
    console.error('waitUntil unavailable, running without it:', e);
  }
}

const EPHEMERAL = 64;

async function tellUser(appId: string, token: string, content: string) {
  try {
    await fetch(`${API}/webhooks/${appId}/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, flags: EPHEMERAL, allowed_mentions: { parse: [] } }),
    });
  } catch (e) {
    console.error('Ephemeral follow-up error:', e);
  }
}

async function updatePatrolCard(interaction: any) {
  const appId: string = interaction.application_id;
  const token: string = interaction.token;
  try {
    await doUpdate(interaction, appId, token);
  } catch (e: any) {
    console.error('Patrol button update crashed:', e);
    await tellUser(appId, token, `Error updating patrol: ${e?.message ?? String(e)}`);
  }
}

async function doUpdate(interaction: any, appId: string, token: string) {
  const messageId: string | undefined = interaction.message?.id;
  const messageFlags: number = interaction.message?.flags ?? 0;
  const customId: string = interaction.data.custom_id;

  const userId: string | undefined = interaction.member?.user?.id ?? interaction.user?.id;
  const label =
    pickDisplayName(interaction.member ?? { user: interaction.user }) ||
    interaction.member?.nick ||
    interaction.member?.user?.global_name ||
    interaction.member?.user?.username ||
    interaction.user?.username;

  if (!userId || !label) {
    await tellUser(appId, token, "Could not detect your Discord name.");
    return;
  }
  const mine = (entry: string) => entry === label;

  const { data: patrol, error } = await supabase
    .from('patrols')
    .select('id, title, date, time, description, image_url, attending, unattending')
    .eq('discord_message_id', messageId)
    .maybeSingle();

  if (error || !patrol) {
    await tellUser(appId, token, `Patrol not found in DB (msg: ${messageId}, err: ${error?.message ?? 'none'}).`);
    return;
  }

  const currentAttending = Array.isArray(patrol.attending) ? patrol.attending : [];
  const currentUnattending = Array.isArray(patrol.unattending) ? patrol.unattending : [];

  const attending: string[] = currentAttending.filter((e: string) => !mine(e));
  const unattending: string[] = currentUnattending.filter((e: string) => !mine(e));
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
    await tellUser(appId, token, `DB save failed: ${upErr?.message ?? 'no row returned'}`);
    return;
  }

  const roster = {
    attending: Array.isArray(saved.attending) ? (saved.attending as string[]) : attending,
    unattending: Array.isArray(saved.unattending) ? (saved.unattending as string[]) : unattending,
  };

  const patchUrl = `${API}/webhooks/${appId}/${token}/messages/@original`;
  const isTest = /^\[test\]/i.test(patrol.title ?? '');
  const hasV2Container = Array.isArray(interaction.message?.components) && interaction.message.components.some((c: any) => c.type === 17);
  const isV2 = ((messageFlags & IS_COMPONENTS_V2) === IS_COMPONENTS_V2) || hasV2Container;

  let patchBody: Record<string, unknown>;
  if (isV2) {
    const v2 = await buildPatrolV2Message({
      title: patrol.title ?? '',
      date: patrol.date ?? '',
      time: patrol.time ?? '',
      description: patrol.description,
      imageUrl: patrol.image_url,
      attending: roster.attending,
      unattending: roster.unattending,
      isTest,
    });
    patchBody = {
      flags: v2.flags,
      components: v2.components,
      allowed_mentions: { parse: [] },
    };
  } else {
    const card = await buildPatrolCard({
      title: patrol.title ?? '',
      date: patrol.date ?? '',
      time: patrol.time ?? '',
      description: patrol.description,
      imageUrl: patrol.image_url,
      attending: roster.attending,
      unattending: roster.unattending,
      mentionEveryone: false,
      isTest,
    });
    patchBody = {
      embeds: card.embeds,
      components: card.components,
      allowed_mentions: { parse: [] },
    };
  }

  const res = await fetch(patchUrl, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patchBody),
  });

  if (res.status !== 200) {
    const errText = await res.text().catch(() => '');
    await tellUser(appId, token, `Discord PATCH failed (${res.status}): ${errText.slice(0, 180)}`);
  }
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (!(await verifyDiscordRequest(request, raw))) {
    return new Response('Bad request signature', { status: 401 });
  }

  const interaction = JSON.parse(raw);
  if (interaction.type === PING) return json({ type: PONG });

  if (interaction.type === MESSAGE_COMPONENT) {
    const id = interaction.data?.custom_id;
    if (id === 'patrol_book_on' || id === 'patrol_not_attending') {
      runInBackground(updatePatrolCard(interaction));
    }
    return json({ type: DEFERRED_UPDATE_MESSAGE });
  }

  return new Response('Unhandled interaction type', { status: 400 });
}
