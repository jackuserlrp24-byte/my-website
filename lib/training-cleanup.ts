import { supabaseAdmin } from '@/lib/portal';
import { deleteMessage } from '@/lib/discord';

// ---- ASSUMPTIONS (adjust if your schema differs) -------------------------------------------------------------
// Table `trainings` with: id, starts_at (timestamptz), completed_at (timestamptz|null),
// and the Discord post it was published as: channel_id + message_id (text|null).
// -------------------------------------------------------------------------------------------------------------

const TZ = 'Europe/London';

function londonParts(d: Date) {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(d);
  const n = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return { y: n('year'), mo: n('month'), d: n('day'), h: n('hour'), mi: n('minute'), s: n('second') };
}

/** Hour of day (0-23) in London right now. */
export const londonHour = (now = new Date()) => londonParts(now).h;

/** Offset (ms) between London wall-clock and UTC at a given instant. Handles BST / GMT. */
function londonOffsetMs(at: Date): number {
  const p = londonParts(at);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant London's current calendar day began (00:00 London time). Anything earlier than this is "yesterday or older". */
export function londonStartOfToday(now = new Date()): Date {
  const { y, mo, d } = londonParts(now);
  const midnightWall = Date.UTC(y, mo - 1, d, 0, 0, 0);
  let guess = new Date(midnightWall - londonOffsetMs(now));
  guess = new Date(midnightWall - londonOffsetMs(guess)); // re-check the offset at the candidate (DST edge)
  return guess;
}

export interface CleanupResult {
  cutoff: string;
  matched: number;
  removed: number;
  discordFailures: number;
  dryRun: boolean;
  ids: string[];
}

/**
 * Removes trainings that are completed OR were scheduled before today (London time).
 * Trainings scheduled today (any hour) or in the future are never touched.
 */
export async function cleanupTrainings(opts: { dryRun?: boolean; now?: Date } = {}): Promise<CleanupResult> {
  const dryRun = !!opts.dryRun;
  const cutoff = londonStartOfToday(opts.now).toISOString().replace(/\.\d{3}Z$/, 'Z');

  const { data, error } = await supabaseAdmin
    .from('trainings')
    .select('id, channel_id, message_id')
    .or(`completed_at.not.is.null,starts_at.lt.${cutoff}`);
  if (error) throw new Error(`Training cleanup query failed: ${error.message}`);

  const rows = (data ?? []) as { id: string; channel_id: string | null; message_id: string | null }[];
  const result: CleanupResult = { cutoff, matched: rows.length, removed: 0, discordFailures: 0, dryRun, ids: rows.map((r) => r.id) };
  if (dryRun || !rows.length) return result;

  // Delete the Discord post first. If that throws, keep the row so tomorrow's run retries it instead of orphaning the post.
  const deletable: string[] = [];
  for (const r of rows) {
    try {
      if (r.channel_id && r.message_id) await deleteMessage(r.channel_id, r.message_id);
      deletable.push(r.id);
    } catch (err) {
      result.discordFailures++;
      console.error(`Training cleanup: could not delete Discord post for ${r.id}:`, err);
    }
  }

  if (deletable.length) {
    const { error: delErr } = await supabaseAdmin.from('trainings').delete().in('id', deletable);
    if (delErr) throw new Error(`Training cleanup delete failed: ${delErr.message}`);
    result.removed = deletable.length;
  }
  return result;
}
