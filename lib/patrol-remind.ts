import { supabaseAdmin } from '@/lib/portal';
import { postMessage } from '@/lib/discord';
import { londonLocalToUtc } from '@/lib/london-time';
import { PATROL_CHANNEL_ID, parseClock, parsePatrolDate } from '@/lib/patrol-cleanup';

const LEAD_MS = 5 * 60 * 1000; // ping this long before the patrol starts
const GRACE_MS = 5 * 60 * 1000; // still send if the scheduler was a little late

/**
 * Five minutes before a patrol starts, pings everyone in the patrol channel to start connecting.
 * Safe to run every minute: each patrol is only ever reminded once (reminded_at is claimed before sending).
 * Needs:  alter table patrols add column if not exists reminded_at timestamptz;
 */
export async function sendPatrolReminders(): Promise<{ checked: number; sent: number }> {
  const result = { checked: 0, sent: 0 };
  const { data, error } = await supabaseAdmin
    .from('patrols')
    .select('id, title, date, time, status, created_at')
    .is('reminded_at', null)
    .neq('status', 'CONCLUDED')
    .order('created_at', { ascending: false })
    .limit(40);
  if (error || !data?.length) return result;

  const now = Date.now();
  for (const p of data as { id: string; title: string | null; date: string | null; time: string | null; created_at: string }[]) {
    result.checked++;
    const date = parsePatrolDate(p.date, new Date(p.created_at));
    const start = parseClock((p.time || '').split('\n')[0]);
    if (!date || !start) continue;

    const startsAt = londonLocalToUtc(date, start).getTime();
    if (now < startsAt - LEAD_MS || now > startsAt + GRACE_MS) continue;

    // Claim it first so two overlapping runs can't both ping.
    const { data: claimed } = await supabaseAdmin
      .from('patrols')
      .update({ reminded_at: new Date().toISOString() })
      .eq('id', p.id)
      .is('reminded_at', null)
      .select('id');
    if (!claimed?.length) continue;

    const isTest = /^\[test\]/i.test(p.title || '');
    const minsLeft = Math.max(0, Math.round((startsAt - now) / 60000));
    const when = minsLeft > 0 ? `starts in ${minsLeft} minute${minsLeft === 1 ? '' : 's'}` : 'is starting now';
    const sent = await postMessage(PATROL_CHANNEL_ID, {
      content: `${isTest ? '' : '@everyone '}**${p.title || 'Patrol'}** ${when}. Start connecting to the server and enjoy your roleplay!`,
      allowed_mentions: isTest ? { parse: [] } : { parse: ['everyone'] },
    });
    if (sent) result.sent++;
    else await supabaseAdmin.from('patrols').update({ reminded_at: null }).eq('id', p.id); // try again next minute
  }
  return result;
}
