import { PATROL_PORTAL_URL, minusMinutes, shortDate } from '@/lib/patrol-embed';
import { getPatrolIcons, withIcon, type PatrolIcons } from '@/lib/patrol-icons';
import { resolveBannerUrl } from '@/lib/patrol-banners';
import { buildPatrolCard, isServerOrganisedPatrol } from '@/lib/patrol-card';

/**
 * The patrol announcement as a Discord Components V2 message (flag 32768).
 *
 * Discord does NOT allow a Container inside a Container (its component reference calls Container a top-level layout
 * component; it may only hold action rows, sections, text displays, media galleries, separators and files, max 10
 * children). Two valid layouts, picked with the PATROL_V2_LAYOUT env var:
 *
 *   "single" (default)  ONE parent Container (accent = state colour) holding, divided by separators:
 *                       header (@everyone / title / description) | schedule | Booked On | Not Attending | banner + footer
 *                       then the ActionRow [Book On] [Not Attending] [View Portal] under the card.
 *   "boxes"             sibling top-level Containers: header (accent), schedule box, Booked On box, Not Attending box,
 *                       banner + footer (accent), then the ActionRow.
 *
 * A V2 message cannot have `content` or `embeds`, so the @everyone lives in the first TextDisplay and the ping is
 * allowed through `allowed_mentions`. Edits must send allowed_mentions: { parse: [] } so they never re-ping.
 */
export const IS_COMPONENTS_V2 = 1 << 15; // 32768

export const PATROL_V2_COLORS = {
  open: 0x80848e, // grey: nobody booked on yet
  booked: 0x23a55a, // green: people are booked on
  cancelled: 0xda373c, // red: cancelled
} as const;

export interface PatrolV2Input {
  title: string;
  date: string;
  iso?: string | null;
  time: string; // "start\nend\nbookingsClose"
  description?: string | null;
  imageUrl?: string | null;
  attending?: string[];
  unattending?: string[];
  isTest?: boolean;
  cancelled?: boolean;
  timestamp?: string;
}

/** True when this patrol should ping @everyone (real "Server - Organised Patrol" posts only). */
export const pingsEveryone = (p: { title?: string | null; isTest?: boolean }) =>
  !p.isTest && isServerOrganisedPatrol(p.title);

const MAX_NAMES = 15; // per roster box (a message may hold 4000 characters of text in total)
const esc = (s: string) => s.replace(/([*_~`|>\\])/g, '\\$1');
const text = (content: string) => ({ type: 10, content });
const box = (content: string) => ({ type: 17, components: [text(content)] });

function rosterText(label: string, icon: string, names: string[], empty: string) {
  const lines = names.slice(0, MAX_NAMES).map((n) => `• ${esc(n)}`.slice(0, 48));
  if (names.length > MAX_NAMES) lines.push(`…and ${names.length - MAX_NAMES} more`);
  return `${withIcon(icon, `**${label} (${names.length})**`)}\n${lines.length ? lines.join('\n') : empty}`;
}

export function buildPatrolV2(p: PatrolV2Input, icons: PatrolIcons) {
  const attending = p.attending ?? [];
  const unattending = p.unattending ?? [];
  const [start, end, close] = String(p.time ?? '').split('\n');
  const day = shortDate(p.date, p.iso);
  const when = (t?: string) => (t && t !== 'TBD' ? `${day} ${t}` : 'TBD');
  const accent = p.cancelled ? PATROL_V2_COLORS.cancelled : attending.length ? PATROL_V2_COLORS.booked : PATROL_V2_COLORS.open;
  const banner = resolveBannerUrl(p.imageUrl);
  const unix = Math.floor((p.timestamp ? Date.parse(p.timestamp) : Date.now()) / 1000);

  const head: string[] = [];
  if (p.isTest) head.push('**Please do not react to this** - this is a test patrol.');
  else if (pingsEveryone(p)) head.push('@everyone');
  head.push(withIcon(/server/i.test(p.title) ? icons.server : '', `**${p.title || 'Patrol Shift'}**`));
  head.push(withIcon(icons.calendar, p.description?.trim() || 'No additional details provided.'));

  const headText = head.join('\n');
  const scheduleText = [
    `**Patrol Starts:** ${when(start)}`,
    `**Patrol Ends:** ${when(end)}`,
    `**Bookings Close:** ${when(close || minusMinutes(start ?? '', 30))}`,
  ].join('\n');
  const bookedText = rosterText('Booked On', icons.booked, attending, 'No one booked on yet.');
  const absentText = rosterText('Not Attending', icons.absent, unattending, 'No one marked absent.');
  const bannerItem = banner ? [{ type: 12, items: [{ media: { url: banner } }] }] : [];
  const footer = text(`-# CO Central Operations Portal • <t:${unix}:f>`);

  const buttons = {
    type: 1,
    components: [
      { type: 2, style: 3, label: 'Book On', ...(icons.btnBook ? { emoji: icons.btnBook } : {}), custom_id: 'patrol_book_on' },
      { type: 2, style: 4, label: 'Not Attending', ...(icons.btnAbsent ? { emoji: icons.btnAbsent } : {}), custom_id: 'patrol_not_attending' },
      { type: 2, style: 5, label: 'View Portal', url: PATROL_PORTAL_URL },
    ],
  };

  const layout = (process.env.PATROL_V2_LAYOUT ?? 'single').toLowerCase() === 'boxes' ? 'boxes' : 'single';
  const divider = { type: 14, divider: true, spacing: 1 }; // Separator

  const components =
    layout === 'boxes'
      ? [
          { type: 17, accent_color: accent, components: [text(headText)] },
          box(scheduleText),
          box(bookedText),
          box(absentText),
          { type: 17, accent_color: accent, components: [...bannerItem, footer] },
          buttons,
        ]
      : [
          {
            type: 17,
            accent_color: accent,
            // 9 children at most (limit is 10)
            components: [
              text(headText),
              divider,
              text(scheduleText),
              divider,
              text(bookedText),
              divider,
              text(absentText),
              ...bannerItem,
              footer,
            ],
          },
          buttons,
        ];

  return { flags: IS_COMPONENTS_V2, components };
}

/** Body for POST / PATCH. Never contains `content` or `embeds`. */
export async function buildPatrolV2Message(p: PatrolV2Input) {
  return buildPatrolV2(p, await getPatrolIcons());
}

/**
 * Edits a posted patrol message from the portal side (not from a button click). Patrols posted before this change are
 * still legacy embed messages, which Discord cannot convert to Components V2, so it looks at the message's flags first.
 */
export async function editPatrolMessage(channelId: string, messageId: string, input: PatrolV2Input): Promise<boolean> {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return false;
  const headers = { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' };
  const url = `https://discord.com/api/v10/channels/${channelId}/messages/${messageId}`;

  let isV2 = true;
  const cur = await fetch(url, { headers });
  if (cur.ok) {
    const flags = ((await cur.json()) as { flags?: number }).flags ?? 0;
    isV2 = (flags & IS_COMPONENTS_V2) === IS_COMPONENTS_V2;
  } else {
    console.error('Could not read the patrol message before editing:', cur.status, await cur.text().catch(() => ''));
  }

  let body: Record<string, unknown>;
  if (isV2) {
    const msg = await buildPatrolV2Message(input);
    body = { flags: msg.flags, components: msg.components, allowed_mentions: { parse: [] } };
  } else {
    const card = await buildPatrolCard({ ...input, mentionEveryone: false });
    body = { embeds: card.embeds, components: card.components, allowed_mentions: { parse: [] } };
  }
  const res = await fetch(url, { method: 'PATCH', headers, body: JSON.stringify(body) });
  if (res.status !== 200) {
    console.error('Patrol card update failed:', res.status, await res.text().catch(() => ''));
    return false;
  }
  return true;
}
