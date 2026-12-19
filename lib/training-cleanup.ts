import { supabaseAdmin } from '@/lib/portal';
import { deleteMessageChecked } from '@/lib/discord';
import { restoreTrainingRoomName } from '@/lib/training-vc';
import type { Training } from '@/lib/portal-types';

// Table `trainings`: id, starts_at, ends_at, completed_at, and the Discord post it was published as
// (discord_channel_id + discord_message_id).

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

/** How long a finished training stays on the portal and in the Discord channel before it is removed. */
export const CLEANUP_GRACE_MS = 60 * 60 * 1000;

/**
 * Removes trainings one hour after they finished: from the portal (trainer panel, trainings page, calendar) and the
 * Discord post. "Finished" = marked complete, otherwise its end time (cancelled ones included). A training that has
 * not started, or is still running, is NEVER touched. Anything that fails to delete from Discord is kept and retried
 * next run. Run it every few minutes (see app/api/cron/trainings).
 */
export async function cleanupTrainings(opts: { dryRun?: boolean; now?: Date } = {}): Promise<CleanupResult> {
  const dryRun = !!opts.dryRun;
  const now = opts.now ?? new Date();
  const threshold = new Date(now.getTime() - CLEANUP_GRACE_MS);
  const cutoff = threshold.toISOString().replace(/\.\d{3}Z$/, 'Z');

  // Wide query (ended or completed before the threshold, or no end time at all); the exact rule is applied below.
  const { data, error } = await supabaseAdmin
    .from('trainings')
    .select('*')
    .or(`completed_at.lt.${cutoff},ends_at.lt.${cutoff},ends_at.is.null`);
  if (error) throw new Error(`Training cleanup query failed: ${error.message}`);

  const rows = ((data ?? []) as Training[]).filter((t) => {
    const starts = new Date(t.starts_at).getTime();
    if (starts > now.getTime()) return false; // hasn't started yet
    const ends = t.ends_at ? new Date(t.ends_at).getTime() : starts + 60 * 60000;
    const finishedAt = t.completed_at ? new Date(t.completed_at).getTime() : ends;
    return finishedAt <= threshold.getTime();
  });

  const result: CleanupResult = { cutoff, matched: rows.length, removed: 0, discordFailures: 0, dryRun, ids: rows.map((r) => r.id) };
  if (dryRun || !rows.length) return result;

  // Delete the Discord post first. If that fails, keep the row so the next run retries it instead of orphaning the post.
  const deletable: string[] = [];
  for (const t of rows) {
    try {
      if (t.room_renamed) await restoreTrainingRoomName(t).catch(() => {});
      const channelId = t.discord_channel_id;
      const ok = !t.discord_message_id || !channelId || !process.env.DISCORD_BOT_TOKEN || (await deleteMessageChecked(channelId, t.discord_message_id));
      if (ok) deletable.push(t.id);
      else result.discordFailures++;
    } catch (err) {
      result.discordFailures++;
      console.error(`Training cleanup: could not delete Discord post for ${t.id}:`, err);
    }
  }

  if (deletable.length) {
    const { error: delErr } = await supabaseAdmin.from('trainings').delete().in('id', deletable);
    if (delErr) throw new Error(`Training cleanup delete failed: ${delErr.message}`);
    result.removed = deletable.length;
  }
  return result;
}
