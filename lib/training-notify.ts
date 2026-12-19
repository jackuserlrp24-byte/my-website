import { supabaseAdmin } from '@/lib/portal';
import { sendDm } from '@/lib/discord';
import type { Training } from '@/lib/portal-types';

/**
 * DM helpers for trainings. Role pings are NOT used for cancel / start any more: everyone who is booked on (and the
 * instructor) gets a DM instead. Needs supabase/training-reminders.sql (adds trainings.reminder_sent_at).
 */

type T = Training & { host_id?: string | null; reminder_sent_at?: string | null };

const COLOR_INFO = 5793266; // blurple
const COLOR_WARN = 16705372; // amber
const COLOR_GOOD = 5763719; // green
const FOOTER = { text: 'Central Operations Portal' };

const ts = (iso: string, style: 't' | 'R' | 'F' = 'F') => `<t:${Math.floor(new Date(iso).getTime() / 1000)}:${style}>`;

const dm = (title: string, description: string, color: number) => ({
  embeds: [{ title, description, color, footer: FOOTER }],
  allowed_mentions: { parse: [] as string[] },
});

/** Everyone who should hear about a change: attendees plus the instructor (deduped, minus whoever made the change). */
export function trainingAudience(t: T, opts: { includeHost?: boolean; exclude?: string[] } = {}): string[] {
  const ids = new Set<string>(t.attending_ids ?? []);
  if (opts.includeHost !== false && t.host_id) ids.add(t.host_id);
  for (const x of opts.exclude ?? []) ids.delete(x);
  return Array.from(ids).filter((id) => /^\d{17,20}$/.test(id));
}

/** Sends one payload to many people; returns how many DMs went through. */
export async function dmMany(ids: string[], payload: Parameters<typeof sendDm>[1]): Promise<number> {
  const results = await Promise.all(ids.map((id) => sendDm(id, payload).catch(() => false)));
  return results.filter(Boolean).length;
}

export function rescheduleDmPayload(t: T, oldStartsAt: string, reason: string) {
  return dm(
    `${t.id} rescheduled`,
    [
      `**${t.title}** has been moved.`,
      `**Was:** ${ts(oldStartsAt)}`,
      `**Now:** ${ts(t.starts_at)} (${ts(t.starts_at, 'R')})`,
      reason ? `**Reason:** ${reason}` : '',
      'You are still booked on. If the new time doesn\'t work, use "Can\'t make it" on the portal.',
    ].filter(Boolean).join('\n'),
    COLOR_WARN
  );
}

export function hostChangeDmPayload(t: T, oldHost: string, newHost: string) {
  return dm(
    `${t.id} instructor changed`,
    [
      `**${t.title}** (${ts(t.starts_at)}) has a new instructor.`,
      `**Was:** ${oldHost}`,
      `**Now:** ${newHost}`,
      'The time and everything else stays the same.',
    ].join('\n'),
    COLOR_INFO
  );
}

export function newHostDmPayload(t: T, by: string) {
  return dm(
    `You are now the instructor for ${t.id}`,
    `${by} made you the instructor for **${t.title}**.\n**Starts:** ${ts(t.starts_at)} (${ts(t.starts_at, 'R')})${t.room_id ? `\n**Room:** <#${t.room_id}>` : ''}`,
    COLOR_GOOD
  );
}

export function startingSoonDmPayload(t: T, role: 'attendee' | 'host') {
  const mins = Math.max(0, Math.round((new Date(t.starts_at).getTime() - Date.now()) / 60000));
  const when = mins <= 1 ? 'in about a minute' : `in about ${mins} minutes`;
  return dm(
    role === 'host' ? `Your training starts soon: ${t.id}` : `Training starting soon: ${t.id}`,
    [
      role === 'host' ? `You are hosting **${t.title}** and it starts ${when}.` : `**${t.title}** starts ${when}. You are booked on.`,
      `**Starts:** ${ts(t.starts_at)} (${ts(t.starts_at, 'R')})`,
      t.room_id ? `**Training room:** <#${t.room_id}>` : '',
      role === 'host' ? 'Get set up in the room, attendees have been reminded too.' : 'Join the training room a few minutes early.',
    ].filter(Boolean).join('\n'),
    role === 'host' ? COLOR_GOOD : COLOR_INFO
  );
}

/** Reminder window: DMs go out once, this many minutes before the start. */
export const REMINDER_LEAD_MINUTES = 15;

export interface ReminderResult {
  trainings: number;
  attendeeDms: number;
  hostDms: number;
}

/**
 * DMs everyone booked on (and the instructor) that their training is about to start. Safe to run every minute or two:
 * each training is claimed with reminder_sent_at first, so nobody is DMed twice. Delay / reschedule clear the flag.
 */
export async function sendTrainingReminders(now = new Date()): Promise<ReminderResult> {
  const result: ReminderResult = { trainings: 0, attendeeDms: 0, hostDms: 0 };
  const horizon = new Date(now.getTime() + REMINDER_LEAD_MINUTES * 60000).toISOString();

  const { data, error } = await supabaseAdmin
    .from('trainings')
    .select('*')
    .is('reminder_sent_at', null)
    .is('cancelled_at', null)
    .is('completed_at', null)
    .gt('starts_at', new Date(now.getTime() - 5 * 60000).toISOString()) // don't remind for something that began 5+ min ago
    .lte('starts_at', horizon);
  if (error) throw new Error(`Training reminder query failed: ${error.message}`);

  for (const row of (data ?? []) as T[]) {
    // Claim it so an overlapping run can't send the same reminder twice.
    const { data: claimed } = await supabaseAdmin
      .from('trainings')
      .update({ reminder_sent_at: now.toISOString() })
      .eq('id', row.id)
      .is('reminder_sent_at', null)
      .select('id');
    if (!claimed?.length) continue;

    result.trainings++;
    const attendees = (row.attending_ids ?? []).filter((id) => /^\d{17,20}$/.test(id) && id !== row.host_id);
    result.attendeeDms += await dmMany(attendees, startingSoonDmPayload(row, 'attendee'));
    if (row.host_id && /^\d{17,20}$/.test(row.host_id)) {
      result.hostDms += (await sendDm(row.host_id, startingSoonDmPayload(row, 'host')).catch(() => false)) ? 1 : 0;
    }
  }
  return result;
}

/** After a delay / reschedule the "starting soon" DM has to go out again for the new time. Best-effort (column may not exist yet). */
export async function resetReminder(trainingId: string): Promise<void> {
  await supabaseAdmin.from('trainings').update({ reminder_sent_at: null }).eq('id', trainingId);
}
