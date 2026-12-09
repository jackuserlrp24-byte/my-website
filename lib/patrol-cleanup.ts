import { supabaseAdmin } from '@/lib/portal';
import { deleteMessageChecked } from '@/lib/discord';
import { londonLocalToUtc } from '@/lib/london-time';

// Same channel lib/patrol-post.ts posts to.
export const PATROL_CHANNEL_ID = '1532786346920247398';
const PAUSE_MS = 400;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** Patrol dates are free text ("Friday, 2 Oct", "2026-10-02", "02/10"). Best effort -> YYYY-MM-DD, or null. */
export function parsePatrolDate(text: string | null, createdAt: Date): string | null {
  const t = (text || '').trim();
  if (!t) return null;
  const baseYear = createdAt.getUTCFullYear();

  let y: number | null = null;
  let m: number | null = null;
  let d: number | null = null;

  let x = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (x) { y = +x[1]; m = +x[2]; d = +x[3]; }

  if (d === null) {
    x = t.match(/(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?/);
    if (x) { d = +x[1]; m = +x[2]; if (x[3]) y = +x[3] < 100 ? 2000 + +x[3] : +x[3]; }
  }
  if (d === null) {
    x = t.match(/(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([A-Za-z]{3,9})/);
    if (x && MONTHS.includes(x[2].slice(0, 3).toLowerCase())) { d = +x[1]; m = MONTHS.indexOf(x[2].slice(0, 3).toLowerCase()) + 1; }
  }
  if (d === null) {
    x = t.match(/([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?/);
    if (x && MONTHS.includes(x[1].slice(0, 3).toLowerCase())) { m = MONTHS.indexOf(x[1].slice(0, 3).toLowerCase()) + 1; d = +x[2]; }
  }
  // Just a day name ("Saturday", "Sat", even "Staturday"): the next one on or after the day the patrol was posted.
  if (d === null) {
    const wd = t.match(/\b(mon|tue|wed|thu|fri|sun)|(sat)|\bsta?t(?=urday)/i);
    const rel = /\btomorrow\b/i.test(t) ? 1 : /\btoday\b/i.test(t) ? 0 : null;
    if (wd || rel !== null) {
      const ldn = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(createdAt);
      const [cy, cm, cd] = ldn.split('-').map(Number);
      const base = new Date(Date.UTC(cy, cm - 1, cd));
      let add = rel ?? 0;
      if (rel === null && wd) {
        const target = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf((wd[1] || 'sat').toLowerCase());
        add = (target - base.getUTCDay() + 7) % 7;
      }
      const r = new Date(base.getTime() + add * 86400_000);
      return `${r.getUTCFullYear()}-${pad(r.getUTCMonth() + 1)}-${pad(r.getUTCDate())}`;
    }
  }
  if (d === null || m === null || m < 1 || m > 12 || d < 1 || d > 31) return null;

  if (y === null) {
    const yearInText = t.match(/\b(20\d{2})\b/);
    y = yearInText ? +yearInText[1] : baseYear;
    // no year written: a date that is long before the post was made means next year
    if (!yearInText && Date.UTC(y, m - 1, d) < createdAt.getTime() - 45 * 86400_000) y += 1;
  }
  return `${y}-${pad(m)}-${pad(d)}`;
}

export const parseClock = (s: string | undefined): string | null => {
  const t = (s || '').trim();
  const x = t.match(/(\d{1,2})(?:[:.]?(\d{2}))?\s*([ap]\.?m\.?)?/i);
  if (!x) return null;
  let h = +x[1];
  const min = x[2] ? +x[2] : 0;
  if (x[3]) {
    const pm = x[3][0].toLowerCase() === 'p';
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (pm ? 12 : 0);
  } else if (!x[2]) {
    return null; // a bare number like "8" is too ambiguous
  }
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
};

/** When the patrol is over. Unreadable date -> 24h after it was posted (same window the portal shows it for). */
function patrolEnd(p: { date: string | null; time: string | null; created_at: string }): Date {
  const created = new Date(p.created_at);
  const date = parsePatrolDate(p.date, created);
  if (!date) return new Date(created.getTime() + 24 * 3600_000);

  const [startRaw, endRaw] = (p.time || '').split('\n');
  const start = parseClock(startRaw);
  const end = parseClock(endRaw);
  if (!end) return londonLocalToUtc(date, '23:59');

  let endAt = londonLocalToUtc(date, end);
  if (start && end <= start) endAt = new Date(endAt.getTime() + 24 * 3600_000); // runs past midnight
  return endAt;
}

export interface PatrolCleanupResult {
  patrols: number; // finished patrols whose Discord post was removed
  failed: number;
}

/**
 * Clears the patrol channel of patrols that are concluded or whose end time has passed.
 * Only the patrol's own Discord post is deleted; the patrol stays on the website. Safe to run often.
 */
export async function clearFinishedPatrolPosts(): Promise<PatrolCleanupResult> {
  const result: PatrolCleanupResult = { patrols: 0, failed: 0 };

  const { data, error } = await supabaseAdmin
    .from('patrols')
    .select('id, discord_message_id, date, time, status, created_at')
    .not('discord_message_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(300);
  if (error || !data?.length) return result;

  const now = Date.now();
  for (const p of data as { id: string; discord_message_id: string; date: string | null; time: string | null; status: string | null; created_at: string }[]) {
    const finished = p.status === 'CONCLUDED' || patrolEnd(p).getTime() <= now;
    if (!finished) continue;

    if (await deleteMessageChecked(PATROL_CHANNEL_ID, p.discord_message_id)) {
      await supabaseAdmin.from('patrols').update({ discord_message_id: null }).eq('id', p.id);
      result.patrols++;
    } else {
      result.failed++; // left in place so tomorrow's run tries again
    }
    await sleep(PAUSE_MS);
  }
  return result;
}
