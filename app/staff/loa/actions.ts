'use server';

import { getPortalUser } from '@/lib/portal';
import { postMessage } from '@/lib/discord';
import { assessReason } from '@/lib/loa';
import { daysBetween, londonToday } from '@/lib/london-time';
import {
  STAFF_LOA_CHANNEL_ID,
  STAFF_LOA_DIVISIONS,
  STAFF_LOA_MAX_ADVANCE_DAYS,
  STAFF_LOA_MAX_DAYS,
  isPersonalReason,
  roleMentions,
} from '@/lib/staff-loa';
import { setLoaNickname } from '@/lib/staff-loa-discord';
import { dmStaffLoa } from '@/lib/staff-loa-interactions';
import type { ActionResult } from '@/lib/portal-types';

const fail = (message: string): ActionResult => ({ ok: false, message });
const lastSent = new Map<string, number>(); // stops double-clicks posting the same request twice
const stamp = (date: string) => `<t:${Math.floor(Date.parse(`${date}T12:00:00Z`) / 1000)}:D>`;

const BLURPLE = 5793266;
const GREEN = 5763719;

export async function requestStaffLoa(formData: FormData): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user) return fail('Please log in again.');
  if (!user.canStaff) return fail('Only staff can send a staff LOA.');

  const startDate = String(formData.get('start_date') ?? '').trim();
  const endDate = String(formData.get('end_date') ?? '').trim();
  const reason = String(formData.get('reason') ?? '').trim().slice(0, 1000);

  // One or more divisions (Met / LAS / LFB / CIV command) the member is on leave from.
  const picked = new Set(formData.getAll('divisions').map(String));
  const divisions = STAFF_LOA_DIVISIONS.filter((d) => picked.has(d.key));
  if (divisions.length === 0) return fail('Pick at least one division (Met, LAS, LFB or CIV command).');

  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(startDate) || !iso.test(endDate)) return fail('Pick a valid start and end date.');

  const fromToday = daysBetween(londonToday(), startDate);
  const length = daysBetween(startDate, endDate) + 1;
  if (fromToday < 0) return fail('The start date cannot be in the past.');
  if (fromToday > STAFF_LOA_MAX_ADVANCE_DAYS) return fail(`An LOA can start at most ${STAFF_LOA_MAX_ADVANCE_DAYS} days from now.`);
  if (length < 1) return fail('The end date must be on or after the start date.');
  if (length > STAFF_LOA_MAX_DAYS) return fail(`An LOA can be at most ${STAFF_LOA_MAX_DAYS} days. For longer, speak to management.`);

  const badReason = assessReason(reason);
  if (badReason) return fail(badReason);

  const last = lastSent.get(user.id) ?? 0;
  if (Date.now() - last < 30_000) return fail('Your request was just sent. Give it a moment before sending another.');
  lastSent.set(user.id, Date.now());

  // Personal reasons (school, work, holiday...) are signed off straight away.
  const auto = isPersonalReason(reason, length);
  const status = auto ? '✅ Approved automatically (personal reason)' : '⏳ Waiting for command to accept';

  const embedFor = (divisionLabel: string) => ({
    title: `${divisionLabel.toUpperCase()} LOA REQUEST`, // e.g. "LAS COMMAND LOA REQUEST"
    color: auto ? GREEN : BLURPLE,
    fields: [
      { name: 'Staff member', value: `${user.name} (<@${user.id}>)`, inline: false },
      { name: 'Division', value: divisionLabel, inline: false },
      { name: 'From', value: stamp(startDate), inline: true },
      { name: 'To', value: stamp(endDate), inline: true },
      { name: 'Length', value: `${length} day${length === 1 ? '' : 's'}`, inline: true },
      { name: 'Reason', value: reason },
      { name: 'Status', value: status },
    ],
    timestamp: new Date().toISOString(),
  });

  // 1) The staff LOA channel always gets the log copy (shows names, never pings).
  const id = await postMessage(STAFF_LOA_CHANNEL_ID, {
    allowed_mentions: { parse: [] as string[] },
    embeds: [embedFor(divisions.map((d) => d.label).join(' + '))],
  });
  if (!id) {
    lastSent.delete(user.id);
    return fail('Could not send your request to Discord. Please try again, or tell a developer.');
  }

  // 2) Auto-approved: rename them now.
  let nicknameOk = true;
  if (auto) nicknameOk = await setLoaNickname(user.id);

  // 3) Each picked division with its own channel gets its own copy.
  //    Needs approval: ping that division's Gold + Silver and add Accept / Decline buttons.
  //    Auto-approved: plain FYI copy, no ping, no buttons.
  await Promise.all(
    divisions
      .filter((d) => d.channelId && d.channelId !== STAFF_LOA_CHANNEL_ID)
      .map((d) => {
        const needsApproval = !auto && d.approverRoleIds.length > 0;
        return postMessage(d.channelId, {
          content: needsApproval ? `${roleMentions(d.approverRoleIds)} new staff LOA request` : undefined,
          allowed_mentions: needsApproval ? { roles: d.approverRoleIds } : { parse: [] as string[] },
          embeds: [embedFor(d.label)],
          components: needsApproval
            ? [
                {
                  type: 1,
                  components: [
                    { type: 2, style: 3, label: 'Accept', custom_id: `staffloa:accept:${d.key}:${user.id}` },
                    { type: 2, style: 4, label: 'Decline', custom_id: `staffloa:decline:${d.key}:${user.id}` },
                  ],
                },
              ]
            : undefined,
        }).catch(() => null); // never blocks the main post
      }),
  );

  if (auto) {
    const dmOk = await dmStaffLoa(
      user.id,
      true,
      `Your LOA (${stamp(startDate)} → ${stamp(endDate)}) was approved automatically.${nicknameOk ? ' [LOA] has been added to your name.' : ''}\n\nBack early? Press the button. Otherwise remove [LOA] from your name when you return.`,
    );
    return {
      ok: true,
      message: nicknameOk
        ? `Your LOA was approved automatically and your nickname has been updated.${dmOk ? '' : " I couldn't DM you - turn on direct messages from server members."}`
        : 'Your LOA was approved automatically, but I could not change your nickname. Ask a manager to do it.',
    };
  }
  return { ok: true, message: 'Your LOA request has been sent to your division command. You will be renamed once it is accepted.' };
}
