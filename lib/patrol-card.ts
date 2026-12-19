import { getPatrolIcons, type PatrolIcons } from '@/lib/patrol-icons';
import { resolveBannerUrl } from '@/lib/patrol-banners';
import { PATROL_PORTAL_URL, minusMinutes, shortDate, type PatrolEmbedInput } from '@/lib/patrol-embed';

/**
 * The patrol announcement as a Discord Components V2 message (IS_COMPONENTS_V2 = 1 << 15):
 *
 *   Container (accent colour = state)
 *     TextDisplay  @everyone / <server> **Title** / <calendar> description
 *     Separator
 *     TextDisplay  Patrol Starts / Patrol Ends / Bookings Close
 *     Separator
 *     TextDisplay  <booked> **Booked On (n)**  + bullets
 *     TextDisplay  <not_attending> **Not Attending (n)** + bullets
 *     Separator
 *     TextDisplay  -# Central Operations Portal • time
 *   ActionRow     [Book On] [Not Attending] [View Portal]
 *
 * V2 limits that shape this: a Container cannot hold bordered sub-containers and there is no side-by-side layout, so
 * the "boxes" are stacked text blocks (inline-code chips for the times). A V2 message cannot also carry `content` or
 * `embeds`, so @everyone lives inside the card. Custom emoji DO render in TextDisplay text.
 *
 * The same builder is used to post AND to edit (PATCH with the same flags) - Book On / Not Attending must call it.
 */
export const IS_COMPONENTS_V2 = 1 << 15;
export const IS_EPHEMERAL = 1 << 6;

export const PATROL_STATE_COLORS = {
  open: 0x80848e, // not booked on (grey) - what the channel post always shows
  booked: 0x23a55a, // booked on (green)
  notAttending: 0xda373c, // not attending (red)
} as const;
export type PatrolCardState = keyof typeof PATROL_STATE_COLORS;

export interface PatrolCardInput extends PatrolEmbedInput {
  state?: PatrolCardState;
  /** Put @everyone at the top (real patrols). Test patrols get a "do not react" notice instead. */
  mentionEveryone?: boolean;
  isTest?: boolean;
}

const MAX_LIST_CHARS = 1400; // V2 allows 4000 characters of text in total across the whole message

const text = (content: string) => ({ type: 10, content });
const divider = () => ({ type: 14, divider: true, spacing: 1 });

function roster(heading: string, icon: string, names: string[], empty: string): string {
  const title = `${icon ? `${icon} ` : ''}**${heading} (${names.length})**`;
  if (!names.length) return `${title}\n${empty}`;
  let out = '';
  let shown = 0;
  for (const n of names) {
    const line = `• ${n}\n`;
    if ((out + line).length > MAX_LIST_CHARS) break;
    out += line;
    shown++;
  }
  const more = names.length - shown;
  return `${title}\n${out.trimEnd()}${more > 0 ? `\n…and ${more} more` : ''}`;
}

export function buildPatrolCardWith(p: PatrolCardInput, icons: PatrolIcons) {
  const [start, end, close] = String(p.time ?? '').split('\n');
  const day = shortDate(p.date, p.iso);
  const when = (t?: string) => (t && t !== 'TBD' ? `${day} ${t}` : 'TBD');
  const stamp = Math.floor(new Date(p.timestamp ?? Date.now()).getTime() / 1000);

  const header = [
    p.mentionEveryone && !p.isTest ? '@everyone' : '',
    p.isTest ? '**Please do not react to this** - this is a test patrol.' : '',
    `${/server/i.test(p.title) && icons.server ? `${icons.server} ` : ''}**${p.title || 'Patrol Shift'}**`,
    `${icons.calendar ? `${icons.calendar} ` : ''}${p.description?.trim() || 'No additional details provided.'}`,
  ].filter(Boolean).join('\n');

  const times = [
    `**Patrol Starts**  \`${when(start)}\``,
    `**Patrol Ends**  \`${when(end)}\``,
    `**Bookings Close**  \`${when(close || minusMinutes(start ?? '', 30))}\``,
  ].join('\n');

  const banner = resolveBannerUrl(p.imageUrl); // 'banner:N' -> the site's own /patrol-banners/N.jpg
  const inner: unknown[] = [
    text(header),
    divider(),
    text(times),
    divider(),
    text(roster('Booked On', icons.booked, p.attending ?? [], 'No one booked on yet.')),
    text(roster('Not Attending', icons.absent, p.unattending ?? [], 'No one marked absent.')),
  ];
  if (banner) inner.push({ type: 12, items: [{ media: { url: banner } }] }); // banner at the bottom, above the footer
  inner.push(divider(), text(`-# Central Operations Portal • <t:${stamp}:f>`));

  return {
    flags: IS_COMPONENTS_V2,
    components: [
      { type: 17, accent_color: PATROL_STATE_COLORS[p.state ?? 'open'], components: inner },
      {
        type: 1,
        components: [
          { type: 2, style: 3, label: 'Book On', ...(icons.btnBook ? { emoji: icons.btnBook } : {}), custom_id: 'patrol_book_on' },
          { type: 2, style: 4, label: 'Not Attending', ...(icons.btnAbsent ? { emoji: icons.btnAbsent } : {}), custom_id: 'patrol_not_attending' },
          { type: 2, style: 5, label: 'View Portal', url: PATROL_PORTAL_URL },
        ],
      },
    ],
  };
}

/** Message body for POST / PATCH (add `allowed_mentions` yourself: { parse: ['everyone'] } for a real patrol, { parse: [] } otherwise). */
export async function buildPatrolCard(p: PatrolCardInput) {
  return buildPatrolCardWith(p, await getPatrolIcons());
}
