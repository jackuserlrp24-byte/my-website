import { PATROL_PORTAL_URL, minusMinutes, shortDate, type PatrolEmbedInput } from '@/lib/patrol-embed';
import { getPatrolIcons, withIcon, type PatrolIcons } from '@/lib/patrol-icons';
import { resolveBannerUrl } from '@/lib/patrol-banners';

export const IS_EPHEMERAL = 1 << 6;

export const PATROL_STATE_COLORS = {
  open: 0x80848e, // not booked on (grey)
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

const MAX_NAMES = 20;
const FOOTER_ICON =
  process.env.PATROL_FOOTER_ICON_URL || 'https://www.centraloperationsportal.com/patrol-icons/logo.png';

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
    if (lines.length < names.length) {
      lines.push(`…and ${names.length - lines.length} more`);
    }
    body = lines.join('\n');
  }
  return {
    name: withIcon(icon, `${label} (${names.length})`),
    value: body,
    inline: true,
  };
}

export function buildPatrolCardWith(p: PatrolCardInput, icons: PatrolIcons) {
  const [start, end, close] = String(p.time ?? '').split('\n');
  const day = shortDate(p.date, p.iso);
  const when = (t?: string) => (t && t !== 'TBD' ? `${day} ${t}` : 'TBD');
  const banner = resolveBannerUrl(p.imageUrl);

  const shouldMentionEveryone = Boolean(p.mentionEveryone && isServerOrganisedPatrol(p.title) && !p.isTest);

  // Automatically turn the left bar green if people are booked on unless an explicit state was passed
  const resolvedState: PatrolCardState =
    p.state ?? ((p.attending?.length ?? 0) > 0 ? 'booked' : 'open');

  const headerTitle = withIcon(/server/i.test(p.title) ? icons.server : '', p.title || 'Patrol Shift');
  const patrolNote = withIcon(icons.calendar, p.description?.trim() || 'No additional details provided.');

  // Places @everyone inside the top of the card right above "Server - Organised Patrol"
  const descriptionLines = [
    ...(shouldMentionEveryone ? ['@everyone'] : []),
    `**${headerTitle}**`,
    patrolNote,
  ];

  const embed: Record<string, unknown> = {
    description: descriptionLines.join('\n'),
    color: PATROL_STATE_COLORS[resolvedState],
    fields: [
      { name: 'Patrol Starts', value: when(start), inline: true },
      { name: 'Patrol Ends', value: when(end), inline: true },
      { name: 'Bookings Close', value: when(close || minusMinutes(start ?? '', 30)), inline: true },
      roster('Booked On', icons.booked, p.attending ?? [], 'No one booked on yet.'),
      roster('Not Attending', icons.absent, p.unattending ?? [], 'No one marked absent.'),
    ],
    footer: { text: 'Central Operations Portal', icon_url: FOOTER_ICON },
    timestamp: p.timestamp ?? new Date().toISOString(),
  };
  if (banner) {
    embed.image = { url: banner };
  }

  // @everyone is shown inside the card; the real ping is sent separately by postPatrol (see pingEveryone), so
  // `content` is only the test notice. This avoids @everyone appearing twice.
  const content = p.isTest ? 'Please do not react to this - this is a test patrol.' : undefined;

  return {
    /** True when this post should notify @everyone (the caller sends the actual ping). */
    pingEveryone: shouldMentionEveryone,
    ...(content ? { content } : {}),
    allowed_mentions: {
      parse: shouldMentionEveryone ? ['everyone'] : [],
    },
    embeds: [embed],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 3,
            label: 'Book On',
            ...(icons.btnBook ? { emoji: icons.btnBook } : {}),
            custom_id: 'patrol_book_on',
          },
          {
            type: 2,
            style: 4,
            label: 'Not Attending',
            ...(icons.btnAbsent ? { emoji: icons.btnAbsent } : {}),
            custom_id: 'patrol_not_attending',
          },
          {
            type: 2,
            style: 5,
            label: 'View Portal',
            url: PATROL_PORTAL_URL,
          },
        ],
      },
    ],
  };
}

/** Message body for POST / PATCH */
export async function buildPatrolCard(p: PatrolCardInput) {
  return buildPatrolCardWith(p, await getPatrolIcons());
}
