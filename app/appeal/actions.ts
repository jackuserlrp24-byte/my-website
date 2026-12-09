'use server';

import { cookies } from 'next/headers';
import { supabaseAdmin } from '@/lib/portal';
import { parseSessionCookie, SESSION_COOKIE } from '@/lib/discord-auth';
import { APPEAL_COOLDOWN_HOURS, createAppealTicket, logNewAppeal, type BanAppeal } from '@/lib/appeals';
import type { ActionResult } from '@/lib/portal-types';

const fail = (message: string): ActionResult => ({ ok: false, message });
const field = (fd: FormData, key: string, max: number) => String(fd.get(key) ?? '').trim().slice(0, max);

const COOLDOWN_HOURS = APPEAL_COOLDOWN_HOURS; // after a denial

export async function submitAppeal(formData: FormData): Promise<ActionResult> {
  const session = parseSessionCookie((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session) return fail('Your login has expired. Please log in with Discord again.');

  const kind: 'ban' | 'timeout' = String(formData.get('kind') ?? '') === 'timeout' ? 'timeout' : 'ban';
  const rpName = field(formData, 'rpName', 80);
  const banReason = field(formData, 'banReason', 1000);
  const appealReason = field(formData, 'appealReason', 1500);
  const extra = field(formData, 'extra', 1000);

  if (banReason.length < 5) return fail(kind === 'timeout' ? 'Tell us what you think you were timed out for.' : 'Tell us what you think you were banned for.');
  if (appealReason.length < 30) return fail(`Explain why ${kind === 'timeout' ? 'your timeout should be removed' : 'you should be unbanned'} (at least 30 characters).`);

  // Ban and timeout appeals are tracked separately (appeal_type is missing on older databases = ban).
  const { data: recent } = await supabaseAdmin
    .from('ban_appeals')
    .select('*')
    .eq('discord_id', session.id)
    .order('created_at', { ascending: false })
    .limit(20);
  const latest = (recent ?? []).find((r) => ((r as { appeal_type?: string }).appeal_type ?? 'ban') === kind) as { status: string; reviewed_at: string | null; final_decision?: boolean | null } | undefined;

  if (latest?.status === 'pending') return fail('You already have an appeal waiting for review.');
  if (latest?.status === 'denied' && latest.final_decision) return fail('Your last appeal was denied and the decision is final. Further appeals will not be reviewed.');
  if (latest?.status === 'denied' && latest.reviewed_at) {
    const waitMs = COOLDOWN_HOURS * 3600_000 - (Date.now() - new Date(latest.reviewed_at).getTime());
    if (waitMs > 0) return fail(`Your last appeal was denied. You can appeal again in ${Math.ceil(waitMs / 3600_000)} hour(s).`);
  }

  const username = session.global_name || session.username || null;
  const { data: row, error } = await supabaseAdmin
    .from('ban_appeals')
    .insert({
      discord_id: session.id,
      username,
      rp_name: rpName || null,
      ban_reason: banReason,
      appeal_reason: appealReason,
      extra: extra || null,
    })
    .select('*')
    .single();

  if (error || !row) {
    console.error('ban_appeals insert failed:', error);
    return fail('Could not save your appeal. Please try again later.');
  }

  let appeal = row as BanAppeal;
  if (kind === 'timeout') {
    // Stored separately so a missing column (older database) can never block the appeal itself.
    const { error: typeErr } = await supabaseAdmin.from('ban_appeals').update({ appeal_type: 'timeout' }).eq('id', row.id);
    if (typeErr) {
      await supabaseAdmin.from('ban_appeals').delete().eq('id', row.id);
      console.error('appeal_type column missing (run: alter table ban_appeals add column appeal_type text default \'ban\'):', typeErr.message);
      return fail('Timeout appeals are not set up yet. Please contact staff.');
    }
    appeal = { ...appeal, appeal_type: 'timeout' };
  }
  const ticket = await createAppealTicket(appeal);
  if (!ticket.ok) {
    // Do not leave a pending appeal that no staff member can see.
    await supabaseAdmin.from('ban_appeals').delete().eq('id', row.id);
    console.error('Appeal ticket failed:', ticket.error);
    return fail(`We could not open your appeal ticket (${ticket.error}) Please try again shortly or contact staff.`);
  }

  await supabaseAdmin.from('ban_appeals').update({ channel_id: ticket.channelId, message_id: ticket.messageId }).eq('id', row.id);
  await logNewAppeal({ ...appeal, channel_id: ticket.channelId, message_id: ticket.messageId });
  return { ok: true, message: 'Your appeal has been sent to staff. You will be told the result here and by Discord DM if possible.' };
}
