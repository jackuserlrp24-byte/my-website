'use server';

import { revalidatePath } from 'next/cache';
import { getPortalUser, supabaseAdmin } from '@/lib/portal';
import { getHistory as getModHistory, listAppealMessages, reviewAppeal, sendAppealMessage, type AppealMessage, type BanAppeal } from '@/lib/appeals';
import { getDetections, type AnticheatDetection } from '@/lib/anticheat';
import { staffRoleLabel } from '@/lib/appeal-signature';
import { editMessage, postMessage } from '@/lib/discord';
import type { ActionResult, ModerationLog } from '@/lib/portal-types';

const fail = (message: string): ActionResult => ({ ok: false, message });

/** All appeals, newest first (Silver+ can view, Gold / management can decide). */
export async function listAppeals(): Promise<BanAppeal[]> {
  const user = await getPortalUser();
  if (!user?.canStaff) return [];
  const { data } = await supabaseAdmin.from('ban_appeals').select('*').order('created_at', { ascending: false }).limit(200);
  return (data ?? []) as BanAppeal[];
}

export async function getAppealHistory(discordId: string): Promise<ModerationLog[]> {
  const user = await getPortalUser();
  if (!user?.canStaff || !/^\d{17,20}$/.test(discordId)) return [];
  return (await getModHistory(discordId)) as unknown as ModerationLog[];
}

export async function decideAppeal(id: string, accept: boolean, note: string, final = false): Promise<ActionResult> {
  const user = await getPortalUser();
  // Must be able to use the staff panel at all, AND be allowed to moderate (gold / management).
  if (!user?.canStaff || !user.canModerate) return fail('You do not have permission to decide ban appeals.');

  const cleanNote = note.trim().slice(0, 800);

  const result = await reviewAppeal(id, accept, user.name, cleanNote, final);
  if (!result.ok) return fail(result.message);

  // Keep the Discord ticket in sync: remove the Accept / Deny buttons and say what happened.
  const { channel_id, message_id } = result.appeal;
  if (channel_id && message_id) {
    await editMessage(channel_id, message_id, { components: [] });
    await postMessage(channel_id, {
      embeds: [
        {
          title: accept ? 'APPEAL ACCEPTED' : 'APPEAL DENIED',
          color: accept ? 5763719 : 15548997,
          description: `${accept ? 'Accepted' : 'Denied'} by **${user.name}** from the web dashboard.${cleanNote ? `\n**Note:** ${cleanNote}` : ''}\n${result.summary}`,
          timestamp: new Date().toISOString(),
        },
      ],
      allowed_mentions: { parse: [] },
    });
  }

  revalidatePath('/dashboard/appeals');
  revalidatePath('/staff/appeals');
  revalidatePath('/staff/management');
  return { ok: true, message: `Appeal ${accept ? 'accepted' : 'denied'}. ${result.summary}` };
}

export async function getAppealMessages(appealId: string): Promise<AppealMessage[]> {
  const user = await getPortalUser();
  if (!user?.canStaff) return [];
  return listAppealMessages(appealId);
}

export async function getAppealDetections(discordId: string): Promise<AnticheatDetection[]> {
  const user = await getPortalUser();
  if (!user?.canStaff || !/^\d{17,20}$/.test(discordId)) return [];
  return getDetections(discordId);
}

/** Any staff member (not only Gold / management) can message the player from the ticket. */
export async function sendTicketMessage(appealId: string, text: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.canStaff) return fail('You do not have permission to message appeal tickets.');
  const r = await sendAppealMessage(appealId, { name: user.name, role: staffRoleLabel(user.roles) }, text);
  if (!r.ok) return fail(r.message);
  revalidatePath('/dashboard/appeals');
  return { ok: true, message: r.dmSent ? 'Message sent to the player by DM and posted in the ticket.' : 'Message saved and posted in the ticket. The player has DMs closed, so they will see it on the appeal page.' };
}
