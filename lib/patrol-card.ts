import { PATROL_PORTAL_URL, minusMinutes, shortDate, type PatrolEmbedInput } from '@/lib/patrol-embed';
import { getPatrolIcons, type PatrolIcons } from '@/lib/patrol-icons';
import { renderPatrolCard, type PatrolImageState } from '@/lib/patrol-image';

/**
 * The patrol announcement as a rendered PNG (see patrol-image.tsx, rendered with next/og so it runs on Cloudflare Workers) + a normal Discord ActionRow underneath:
 *
 *   [ @everyone ]  (message content, so the ping really fires - Discord never pings from an image)
 *   patrol.png     (2x retina attachment: header, 3-col times grid, 2-col rosters grid, footer)
 *   ActionRow      [Book On] [Not Attending] [View Portal]
 *
 * The same builder is used to post AND to edit: Book On / Not Attending must call buildPatrolCard() again and
 * PATCH with patrolCardForm(card) - an edit that only changes `components` would keep the old image.
 */
export const IS_EPHEMERAL = 1 << 6;

export const PATROL_STATE_COLORS = {
  open: 0x80848e, // not booked on (grey) - what the channel post always shows
  booked: 0x23a55a, // booked on (green)
  notAttending: 0xda373c, // not attending (red)
} as const;
export type PatrolCardState = keyof typeof PATROL_STATE_COLORS;

export interface PatrolCardInput extends PatrolEmbedInput {
  state?: PatrolCardState;
  /** Ping @everyone (real patrols). Test patrols get a "do not react" pill instead. */
  mentionEveryone?: boolean;
  isTest?: boolean;
}

export const PATROL_IMAGE_NAME = 'patrol.png';

const stampText = (iso?: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(iso ?? Date.now())).replace(',', '');

function actionRow(icons: PatrolIcons) {
  return {
    type: 1,
    components: [
      { type: 2, style: 3, label: 'Book On', ...(icons.btnBook ? { emoji: icons.btnBook } : {}), custom_id: 'patrol_book_on' },
      { type: 2, style: 4, label: 'Not Attending', ...(icons.btnAbsent ? { emoji: icons.btnAbsent } : {}), custom_id: 'patrol_not_attending' },
      { type: 2, style: 5, label: 'View Portal', url: PATROL_PORTAL_URL },
    ],
  };
}

export interface PatrolCard {
  /** JSON part of the message: content, components, attachments. Add `allowed_mentions` yourself. */
  payload: Record<string, unknown>;
  file: { name: string; data: Buffer };
}

export async function buildPatrolCardWith(p: PatrolCardInput, icons: PatrolIcons): Promise<PatrolCard> {
  const [start, end, close] = String(p.time ?? '').split('\n');
  const day = shortDate(p.date, p.iso);
  const when = (t?: string) => (t && t !== 'TBD' ? `${day} ${t}` : 'TBD');
  const state = (p.state ?? 'open') as PatrolImageState;

  const data = await renderPatrolCard({
    title: p.title || 'Patrol Shift',
    description: p.description,
    imageUrl: p.imageUrl,
    starts: when(start),
    ends: when(end),
    closes: when(close || minusMinutes(start ?? '', 30)),
    attending: p.attending ?? [],
    unattending: p.unattending ?? [],
    state,
    showEveryone: !!p.mentionEveryone && !p.isTest,
    isTest: p.isTest,
    timestampText: stampText(p.timestamp),
  });

  const alt = `${p.title || 'Patrol Shift'}. Starts ${when(start)}, ends ${when(end)}. ` +
    `${(p.attending ?? []).length} booked on, ${(p.unattending ?? []).length} not attending.`;

  return {
    payload: {
      ...(p.mentionEveryone && !p.isTest ? { content: '@everyone' } : {}),
      attachments: [{ id: 0, filename: PATROL_IMAGE_NAME, description: alt.slice(0, 1024) }],
      components: [actionRow(icons)],
    },
    file: { name: PATROL_IMAGE_NAME, data },
  };
}

/** Message for POST / PATCH. Send it with patrolCardForm(). */
export async function buildPatrolCard(p: PatrolCardInput): Promise<PatrolCard> {
  return buildPatrolCardWith(p, await getPatrolIcons());
}

/**
 * multipart/form-data body for POST / PATCH (do NOT set Content-Type yourself - fetch adds the boundary).
 * `extra` is merged into the JSON, e.g. { allowed_mentions: { parse: ['everyone'] } }.
 * For an interaction response (type 7 / 4) pass the whole callback as `wrap`:
 *   patrolCardForm(card, {}, (msg) => ({ type: 7, data: msg }))
 */
export function patrolCardForm(card: PatrolCard, extra: Record<string, unknown> = {}, wrap?: (msg: Record<string, unknown>) => unknown): FormData {
  const msg = { ...card.payload, ...extra };
  const form = new FormData();
  form.append('payload_json', JSON.stringify(wrap ? wrap(msg) : msg));
  form.append('files[0]', new Blob([new Uint8Array(card.file.data)], { type: 'image/png' }), card.file.name);
  return form;
}

/**
 * Edits the message a button was pressed on, AFTER you have already answered the interaction with a deferred update
 * ({ type: 6 }). Rendering the PNG can take longer than Discord's 3 seconds on a cold start, so never render before replying.
 * `interaction` needs `application_id` and `token` (both are on every interaction payload).
 */
export async function editPatrolAfterDefer(
  interaction: { application_id: string; token: string },
  card: PatrolCard,
  extra: Record<string, unknown> = {},
): Promise<boolean> {
  const res = await fetch(`https://discord.com/api/v10/webhooks/${interaction.application_id}/${interaction.token}/messages/@original`, {
    method: 'PATCH',
    body: patrolCardForm(card, extra),
  });
  if (!res.ok) console.error('Patrol card edit failed:', res.status, await res.text().catch(() => ''));
  return res.ok;
}
