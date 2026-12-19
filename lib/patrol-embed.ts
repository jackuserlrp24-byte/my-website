import { parsePatrolDate } from '@/lib/patrol-cleanup';
import { weekdayInText } from '@/lib/london-time';
import { getPatrolIcons, withIcon, type PatrolIcons } from '@/lib/patrol-icons';

/**
 * The patrol announcement, laid out like the design:
 *   [icon] Title
 *   [cal]  description
 *   Patrol Starts | Patrol Ends | Bookings Close
 *   Booked On (n) | Not Attending (n)
 *   footer: Central Operations Portal + timestamp
 * Buttons: Book On (green) | Not Attending (red) | View Portal (link).
 *
 * Use buildPatrolMessage() everywhere the patrol post is created OR edited (posting, Book On, Not Attending, ...)
 * so it never drifts from this layout.
 */

/** Bar colour. A Discord message is the same for everyone, so the channel post uses `open`; use the other two for
 *  the private (ephemeral / DM) confirmation shown to the person who pressed the button. */
export const PATROL_COLORS = {
  open: 0x23a55a, // all three states are the same green, so the side bar never changes colour
  booked: 0x23a55a,
  notAttending: 0x23a55a,
} as const;
export type PatrolViewState = keyof typeof PATROL_COLORS;
/** The side bar of the patrol card in the channel: always green, whatever the state. */
export const PATROL_CARD_COLOR = 0x23a55a;

export const PATROL_PORTAL_URL = 'https://www.centraloperationsportal.com/dashboard/patrols';
// Logo next to the footer text. Defaults to public/patrol-icons/logo.png; override with PATROL_FOOTER_ICON_URL.
const FOOTER_ICON = process.env.PATROL_FOOTER_ICON_URL || 'https://www.centraloperationsportal.com/patrol-icons/logo.png?v=3';

export interface PatrolEmbedInput {
  title: string;
  /** Stored date text, e.g. "Friday, 20 November". */
  date: string;
  /** ISO date (YYYY-MM-DD) when known; gives the exact "Fri 20 Nov" form. */
  iso?: string | null;
  /** Stored `time` column: "start\nend" or "start\nend\nbookingsClose". */
  time: string;
  description?: string | null;
  imageUrl?: string | null;
  /** Booked-on / not-attending display lines, e.g. "[101MR] Sir W.Wray". */
  attending?: string[];
  unattending?: string[];
  state?: PatrolViewState;
  timestamp?: string;
}

/**
 * Discord embeds cannot draw a box around a field, so each field is a code block that holds BOTH the heading and the
 * text: that gives the dark rounded box from the design (the field's own name is blank). Custom emoji do not render
 * inside code blocks, so the Booked On / Not Attending headings have no icon in this mode.
 * Set PATROL_BOXED_FIELDS=off for plain fields instead (heading above, with its icon).
 */
const BOXED = (process.env.PATROL_BOXED_FIELDS ?? 'on').toLowerCase() !== 'off';
const BLANK = '\u200b';
const fence = (text: string) => `\`\`\`\n${text}\n\`\`\``;
const BOX_OVERHEAD = 8;

/** One field: boxed (heading inside the box) or plain (heading as the field name). */
function field(label: string, icon: string, body: string) {
  return BOXED
    ? { name: BLANK, value: fence(`${label}\n${body}`), inline: true }
    : { name: withIcon(icon, label), value: body, inline: true };
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const isHHMM = (v: string) => /^\d{1,2}:\d{2}$/.test(v);

/** "HH:MM" minus N minutes (same day, clamped at 00:00). */
export function minusMinutes(hhmm: string, mins: number): string {
  if (!isHHMM(hhmm)) return 'TBD';
  const [h, m] = hhmm.split(':').map(Number);
  const t = Math.max(0, h * 60 + m - mins);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** Bookings close this many minutes before the patrol starts (unless staff typed a custom close time). */
export const BOOKINGS_CLOSE_MINS = 5;

/** The `time` column value: start, end and (default 5 min before start) when bookings close. */
export function buildTimeString(start: string, end: string, close?: string | null): string {
  const s = start || 'TBD';
  return `${s}\n${end || 'TBD'}\n${close || minusMinutes(s, BOOKINGS_CLOSE_MINS)}`;
}

/**
 * The "HH:MM" bookings close at, from the stored `time` column ("start\nend\nclose").
 * Patrols posted before this change stored start-30 as their default; that old default counts as "not set" so
 * they also close 5 minutes before the start. A close time staff typed in on purpose is kept.
 * Returns null when the start time is TBD (nothing to work out).
 */
export function resolveCloseTime(time: string): string | null {
  const [start, , close] = String(time ?? '').split('\n');
  if (!isHHMM(start ?? '')) return isHHMM(close ?? '') ? close : null;
  const legacyDefault = minusMinutes(start, 30);
  if (isHHMM(close ?? '') && close !== legacyDefault) return close;
  return minusMinutes(start, BOOKINGS_CLOSE_MINS);
}

/** Current London date (YYYY-MM-DD) and minutes since midnight. */
function londonNow(now: Date): { iso: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now);
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? '0';
  return { iso: `${get('year')}-${get('month')}-${get('day')}`, minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')) };
}

/** True once bookings have closed: from the close time (default 5 min before the start) onwards, London time. */
export function bookingsClosed(p: { date: string; time: string; iso?: string | null }, now: Date = new Date()): boolean {
  const closeAt = resolveCloseTime(p.time);
  if (!closeAt) return false;
  const iso = p.iso || parsePatrolDate(p.date, now);
  if (!iso) return false;
  const n = londonNow(now);
  const diffDays = (Date.parse(iso) - Date.parse(n.iso)) / 86400000;
  if (diffDays > 200) return true; // date got read as next year because it has already passed
  if (diffDays > 0) return false;
  if (diffDays < 0) return true;
  const [h, m] = closeAt.split(':').map(Number);
  return n.minutes >= h * 60 + m;
}

export function shortDate(date: string, iso?: string | null): string {
  const real = iso || parsePatrolDate(date, new Date());
  if (!real) return date || 'TBD';
  const [y, m, d] = real.split('-').map(Number);
  const wd = weekdayInText(date);
  const weekday = wd ? wd.slice(0, 3) : WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday} ${d} ${MON[m - 1]}`;
}

function listField(label: string, icon: string, names: string[], empty: string) {
  const lines = names.map((n) => `• ${n}`);
  let value = lines.join('\n');
  if (!lines.length) value = empty;
  else if (value.length > 1024 - BOX_OVERHEAD - 40) {
    let shown = 0;
    let out = '';
    for (const l of lines) {
      if ((out + l + '\n').length > 940 - BOX_OVERHEAD) break;
      out += l + '\n';
      shown++;
    }
    value = `${out}…and ${lines.length - shown} more`;
  }
  return field(`${label} (${names.length})`, icon, value);
}

export function buildPatrolEmbed(p: PatrolEmbedInput, icons: PatrolIcons) {
  const [start, end, close] = String(p.time ?? '').split('\n');
  const day = shortDate(p.date, p.iso);
  const when = (t?: string) => (t && t !== 'TBD' ? `${day} ${t}` : 'TBD');

  const embed: Record<string, unknown> = {
    title: withIcon(/server/i.test(p.title) ? icons.server : '', p.title || 'Patrol Shift'),
    description: withIcon(icons.calendar, p.description?.trim() || 'No additional details provided.'),
    color: PATROL_CARD_COLOR,
    fields: [
      field('Patrol Starts', '', when(start)),
      field('Patrol Ends', '', when(end)),
      field('Bookings Close', '', when(resolveCloseTime(p.time) ?? close)),
      listField('Booked On', icons.booked, p.attending ?? [], 'No one booked on yet.'),
      listField('Not Attending', icons.absent, p.unattending ?? [], 'No one marked absent.'),
    ],
    footer: { text: 'Central Operations Portal', ...(FOOTER_ICON ? { icon_url: FOOTER_ICON } : {}) },
    timestamp: p.timestamp ?? new Date().toISOString(),
  };
  if (p.imageUrl) embed.image = { url: p.imageUrl };
  return embed;
}

export function patrolButtons(icons: PatrolIcons, closed = false) {
  return [
    {
      type: 1,
      components: [
        { type: 2, style: 3, label: 'Book On', ...(icons.btnBook ? { emoji: icons.btnBook } : {}), custom_id: 'patrol_book_on', disabled: closed },
        { type: 2, style: 4, label: 'Not Attending', ...(icons.btnAbsent ? { emoji: icons.btnAbsent } : {}), custom_id: 'patrol_not_attending', disabled: closed },
        { type: 2, style: 5, label: 'View Portal', url: PATROL_PORTAL_URL },
      ],
    },
  ];
}

/** Embed + buttons, ready to POST or PATCH as a Discord message body. Async: it makes sure the bot's icons exist first. */
export async function buildPatrolMessage(p: PatrolEmbedInput) {
  const icons = await getPatrolIcons();
  return { embeds: [buildPatrolEmbed(p, icons)], components: patrolButtons(icons, bookingsClosed(p)) };
}
