import { createClient } from '@supabase/supabase-js';
import { renderPatrolImage } from '@/lib/patrol-image';
import { PATROL_PORTAL_URL } from '@/lib/patrol-embed';
import { buildPatrolCard } from '@/lib/patrol-card';

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

const API = 'https://discord.com/api/v10';
const IS_COMPONENTS_V2 = 32768; // 1 << 15

// Interaction types / callback types
const PING = 1;
const MESSAGE_COMPONENT = 3;
const PONG = 1;
const DEFERRED_UPDATE_MESSAGE = 6;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const hexToBytes = (hex: string) => Uint8Array.from(hex.match(/.{1,2}/g)!.map((b) => parseInt(b, 16)));

async function verifyDiscordRequest(req: Request, rawBody: string): Promise<boolean> {
  const sig = req.headers.get('x-signature-ed25519');
  const ts = req.headers.get('x-signature-timestamp');
  const pub = process.env.DISCORD_PUBLIC_KEY;
  if (!sig || !ts || !pub) return false;
  try {
    const key = await crypto.subtle.importKey('raw', hexToBytes(pub), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify('Ed25519', key, hexToBytes(sig), new TextEncoder().encode(ts + rawBody));
  } catch (e) {
    console.error('Signature verification error:', e);
    return false;
  }
}

/** Run work after the response is sent. Cloudflare Workers: ctx.waitUntil (via OpenNext). */
async function runInBackground(work: Promise<unknown>) {
  const safe = work.catch((e) => console.error('Patrol interaction background job failed:', e));
  try {
    const { getCloudflareContext } = await import('@opennextjs/cloudflare');
    getCloudflareContext().ctx.waitUntil(safe);
  } catch {
    // Not on Workers (local dev): just let the promise run.
    void safe;
  }
}

/** Components V2 body: Container > MediaGallery (the card image) + ActionRow (buttons). No content, no embeds. */
function buildV2Components(filename: string) {
  return [
    {
      type: 17, // Container
      components: [
        { type: 12, items: [{ media: { url: `attachment://${filename}` } }] }, // MediaGallery
        {
          type: 1,
          components: [
            { type: 2, style: 3, label: 'Book On', custom_id: 'patrol_book_on' },
            { type: 2, style: 4, label: 'Not Attending', custom_id: 'patrol_not_attending' },
            { type: 2, style: 5, label: 'View Portal', url: PATROL_PORTAL_URL },
          ],
        },
      ],
    },
  ];
}

async function updatePatrolCard(interaction: any) {
  const appId: string = interaction.application_id;
  const token: string = interaction.token;
  const messageId: string | undefined = interaction.message?.id;
  const customId: string = interaction.data.custom_id;
  const userId: string = interaction.member?.user?.id ?? interaction.user?.id;
  const name: string =
    interaction.member?.nick ?? interaction.member?.user?.global_name ?? interaction.member?.user?.username ?? userId;
  const label = String(name).slice(0, 60); // plain name: mentions do not render in code blocks or images
  const mine = (entry: string) => entry === label;

  // 1) Database update
  const { data: patrol, error } = await supabase
    .from('patrols')
    .select('id, title, date, time, description, image_url, attending, unattending')
    .eq('discord_message_id', messageId)
    .maybeSingle();
  if (error || !patrol) {
    console.error('Patrol lookup failed:', error?.message ?? `no patrol for message ${messageId}`);
    return;
  }

  const attending: string[] = (patrol.attending ?? []).filter((e: string) => !mine(e));
  const unattending: string[] = (patrol.unattending ?? []).filter((e: string) => !mine(e));
  if (customId === 'patrol_book_on') attending.push(label);
  else if (customId === 'patrol_not_attending') unattending.push(label);
  else return;

  const { error: upErr } = await supabase.from('patrols').update({ attending, unattending }).eq('id', patrol.id);
  if (upErr) {
    console.error('Patrol attendance update failed:', upErr.message);
    return;
  }

  const patchUrl = `${API}/webhooks/${appId}/${token}/messages/@original`;
  const isV2Message = ((interaction.message?.flags ?? 0) & IS_COMPONENTS_V2) === IS_COMPONENTS_V2;

  if (!isV2Message) {
    // Legacy embed message (what postPatrol posts today). Discord will NOT let it switch to Components V2,
    // so rebuild the embed card with the new names and PATCH that.
    const isTest = /^\[test\]/i.test(patrol.title ?? '');
    const card = await buildPatrolCard({
      title: patrol.title ?? '',
      date: patrol.date ?? '',
      time: patrol.time ?? '',
      description: patrol.description,
      imageUrl: patrol.image_url,
      attending,
      unattending,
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
    }
    return;
  }

  // 2) Components V2 image card: render the image
  const png = await renderPatrolImage({
    title: patrol.title ?? '',
    date: patrol.date ?? '',
    time: patrol.time ?? '',
    description: patrol.description,
    imageUrl: patrol.image_url,
    attending,
    unattending,
  });

  // 3) PATCH @original. One unique filename, used for BOTH the uploaded file and the MediaGallery URL,
  //    so Discord's CDN can never serve a cached copy of the old image.
  const filename = `patrol-${Date.now()}.png`;
  const payload = {
    flags: IS_COMPONENTS_V2, // keep Components V2; never send content or embeds
    attachments: [], // drop the old attachment(s)
    components: buildV2Components(filename),
    allowed_mentions: { parse: [] },
  };

  const form = new FormData();
  form.append('payload_json', JSON.stringify(payload));
  // .slice().buffer copies into a plain ArrayBuffer (a Uint8Array may be backed by a SharedArrayBuffer, which BlobPart rejects)
  const blob = new Blob([png.slice().buffer], { type: 'image/png' });
  form.append('files[0]', blob, filename);

  const res = await fetch(patchUrl, { method: 'PATCH', body: form });
  if (res.status !== 200) {
    console.error('Discord rejected patrol card PATCH:', res.status, await res.text().catch(() => '<unreadable body>'));
  }
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (!(await verifyDiscordRequest(request, raw))) return new Response('Bad request signature', { status: 401 });

  const interaction = JSON.parse(raw);
  if (interaction.type === PING) return json({ type: PONG });

  if (interaction.type === MESSAGE_COMPONENT) {
    const id = interaction.data?.custom_id;
    if (id === 'patrol_book_on' || id === 'patrol_not_attending') {
      // Rule 1: do the slow work AFTER responding, and respond with type 6 right now.
      await runInBackground(updatePatrolCard(interaction));
      return json({ type: DEFERRED_UPDATE_MESSAGE });
    }
  }
  return json({ type: DEFERRED_UPDATE_MESSAGE });
}
