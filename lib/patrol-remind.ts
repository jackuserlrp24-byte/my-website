import { supabaseAdmin } from '@/lib/portal';
import { postMessage } from '@/lib/discord';
import { londonLocalToUtc } from '@/lib/london-time';
import { parseClock, parsePatrolDate } from '@/lib/patrol-cleanup';
import { isTestPatrolTitle, patrolChannelFor } from '@/lib/patrol-channel';

const LEAD_MS = 5 * 60 * 1000; // ping this long before the patrol starts
const GRACE_MS = 5 * 60 * 1000; // still send if the scheduler was a little late

/**
 * Five minutes before a patrol starts, pings everyone in the patrol channel to start connecting.
 * Safe to run every minute: each patrol is only ever reminded once (reminded_at is claimed before sending).
 * Needs:  alter table patrols add column if not exists reminded_at timestamptz;
 */
export async function sendPatrolReminders(): Promise<{ checked: number; sent: number; error?: string; details?: string[] }> {
  const result: { checked: number; sent: number; error?: string; details?: string[] } = { checked: 0, sent: 0, details: [] };
  const { data, error } = await supabaseAdmin
    .from('patrols')
    .select('id, title, date, time, status, created_at')
    .is('reminded_at', null)
    .neq('status', 'CONCLUDED')
    .order('created_at', { ascending: false })
    .limit(40);
  if (error) {
    console.error('Patrol reminder query failed:', error.message);
    result.error = `${error.message} (run patrols.sql so the reminded_at column exists)`;
    return result;
  }
  if (!data?.length) {
    result.details!.push('No patrols waiting for a reminder.');
    return result;
  }

  const now = Date.now();
  for (const p of data as { id: string; title: string | null; date: string | null; time: string | null; created_at: string }[]) {
    result.checked++;
    const date = parsePatrolDate(p.date, new Date(p.created_at));
    const start = parseClock((p.time || '').split('\n')[0]);
    if (!date || !start) {
      result.details!.push(`${p.id}: could not read date "${p.date}" / time "${(p.time || '').split('\n')[0]}"`);
      continue;
    }

    const startsAt = londonLocalToUtc(date, start).getTime();
    if (now < startsAt - LEAD_MS || now > startsAt + GRACE_MS) {
      result.details!.push(`${p.id}: starts ${new Date(startsAt).toISOString()} (${Math.round((startsAt - now) / 60000)} min away) - not in the 5 minute window`);
      continue;
    }

    // Claim it first so two overlapping runs can't both ping.
    const { data: claimed } = await supabaseAdmin
      .from('patrols')
      .update({ reminded_at: new Date().toISOString() })
      .eq('id', p.id)
      .is('reminded_at', null)
      .select('id');
    if (!claimed?.length) continue;

    const isTest = isTestPatrolTitle(p.title);
    const minsLeft = Math.max(0, Math.round((startsAt - now) / 60000));
    const when = minsLeft > 0 ? `starts in ${minsLeft} minute${minsLeft === 1 ? '' : 's'}` : 'is starting now';
    const sent = await postMessage(patrolChannelFor(p.title), {
      content: `${isTest ? '' : '@everyone '}**${p.title || 'Patrol'}** ${when}. Start connecting to the server and enjoy your roleplay!`,
      allowed_mentions: isTest ? { parse: [] } : { parse: ['everyone'] },
    });
    if (sent) {
      result.sent++;
      result.details!.push(`${p.id}: reminder sent`);
    } else {
      result.details!.push(`${p.id}: Discord refused the message (check the bot can post in channel ${patrolChannelFor(p.title)})`);
      await supabaseAdmin.from('patrols').update({ reminded_at: null }).eq('id', p.id); // try again next minute
    }
  }
  return result;
}
