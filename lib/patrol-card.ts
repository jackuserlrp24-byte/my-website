import { PATROL_PORTAL_URL, minusMinutes, shortDate, type PatrolEmbedInput } from '@/lib/patrol-embed';
import { getPatrolIcons, withIcon, type PatrolIcons } from '@/lib/patrol-icons';
import { resolveBannerUrl } from '@/lib/patrol-banners';

/**
 * The patrol announcement as a normal Discord embed (no image rendering, so it is free and fast on Cloudflare):
 *
 *   message content   @everyone  (Discord draws a real mention pill)
 *   embed             left bar = green
 *                     title      [server icon] Server - Organised Patrol
 *                     desc       [calendar icon] Weekend early start patrol !
 *                     row 1      three inline fields: Patrol Starts | Patrol Ends | Bookings Close
 *                     row 2      two inline fields:   [people icon] Booked On (n) | [person-minus icon] Not Attending (n)
 *                     image      the patrol banner, at the bottom
 *                     footer     [CO icon] Central Operations Portal  + timestamp
 *   ActionRow         [Book On] [Not Attending] [View Portal]
 *
 * Each field's value is a code block, which is how a Discord embed gets the dark rounded "box". Use buildPatrolCard()
 * everywhere the patrol post is created OR edited (posting, attendance updates) so it never drifts from this layout.
 */
export const IS_EPHEMERAL = 1 << 6;

export const PATROL_STATE_COLORS = {
  open: 0x23a55a, // green: the side bar is always green (what the channel post shows, booked or not)
  booked: 0x23a55a, // booked on (green)
  notAttending: 0xda373c, // not attending (red)
} as const;
export type PatrolCardState = keyof typeof PATROL_STATE_COLORS;

/** @everyone is only used for the "Server - Organised Patrol" posts. */
export const isServerOrganisedPatrol = (title: string | null | undefined) =>
  /server/i.test(title ?? '') && /organi[sz]ed/i.test(title ?? '');

export interface PatrolCardInput extends PatrolEmbedInput {
  state?: PatrolCardState;
  /** Put @everyone in the message (real patrols). Test patrols get a "do not react" notice instead. */
  mentionEveryone?: boolean;
  isTest?: boolean;
}

const MAX_NAMES = 20; // per roster box; the rest become "…and N more" (a field value is limited to 1024 characters)
const FOOTER_ICON = process.env.PATROL_FOOTER_ICON_URL || 'https://www.centraloperationsportal.com/patrol-icons/logo.png?v=3';

// The dark "box" around each field is a code block. PATROL_BOXES=off gives plain text instead (no ``` at all).
const BOXES = (process.env.PATROL_BOXES ?? 'on').toLowerCase() !== 'off';
const fence = (body: string) => (BOXES ? `\`\`\`\n${body}\n\`\`\`` : body);

function roster(label: string, icon: string, names: string[], empty: string) {
  let body = empty;
  if (names.length) {
    const lines: string[] = [];
    let size = 0;
    for (const n of names.slice(0, MAX_NAMES)) {
      const line = `• ${n}`.slice(0, 60);
      if (size + line.length + 1 > 900) break;
      lines.push(line);
      size += line.length + 1;
    }
    if (lines.length < names.length) lines.push(`…and ${names.length - lines.length} more`);
    body = lines.join('\n');
  }
  return { name: withIcon(icon, `${label} (${names.length})`), value: fence(body), inline: true };
}

export function buildPatrolCardWith(p: PatrolCardInput, icons: PatrolIcons) {
  const [start, end, close] = String(p.time ?? '').split('\n');
  const day = shortDate(p.date, p.iso);
  const when = (t?: string) => (t && t !== 'TBD' ? `${day} ${t}` : 'TBD');
  const banner = resolveBannerUrl(p.imageUrl); // 'banner:N' -> the site's own /patrol-banners/N.jpg

  // @everyone sits INSIDE the card (first line, above the title) for Server - Organised Patrol posts. Text in an embed
  // shows as a mention but never notifies anyone, so the real ping is sent separately (see postPatrol).
  const inside = !p.isTest && !!p.mentionEveryone && isServerOrganisedPatrol(p.title);
  const titleLine = withIcon(/server/i.test(p.title) ? icons.server : '', `**${p.title || 'Patrol Shift'}**`);
  const descLine = withIcon(icons.calendar, p.description?.trim() || 'No additional details provided.');

  const embed: Record<string, unknown> = {
    ...(inside ? {} : { title: withIcon(/server/i.test(p.title) ? icons.server : '', p.title || 'Patrol Shift') }),
    description: inside ? `@everyone\n${titleLine}\n${descLine}` : descLine,
    color: PATROL_STATE_COLORS.open, // always green
    fields: [
      { name: 'Patrol Starts', value: fence(when(start)), inline: true },
      { name: 'Patrol Ends', value: fence(when(end)), inline: true },
      { name: 'Bookings Close', value: fence(when(close || minusMinutes(start ?? '', 30))), inline: true },
      roster('Booked On', icons.booked, p.attending ?? [], 'No one booked on yet.'),
      roster('Not Attending', icons.absent, p.unattending ?? [], 'No one marked absent.'),
    ],
    footer: { text: 'Central Operations Portal', icon_url: FOOTER_ICON },
    timestamp: p.timestamp ?? new Date().toISOString(),
  };
  if (banner) embed.image = { url: banner };

  // `content` is only the test notice now; the @everyone lives in the embed.
  const content = p.isTest ? '**Please do not react to this** - this is a test patrol.' : undefined;

  return {
    /** True when this post should notify @everyone (the caller sends the actual ping). */
    pingEveryone: inside,
    ...(content ? { content } : {}),
    embeds: [embed],
    components: [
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
