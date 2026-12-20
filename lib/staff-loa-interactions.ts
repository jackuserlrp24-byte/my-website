import { postMessage } from '@/lib/discord';
import { STAFF_LOA_CHANNEL_ID, STAFF_LOA_DIVISIONS, type StaffLoaDivision } from '@/lib/staff-loa';
import { DEVELOPER_ROLE_IDS } from '@/lib/portal';
import { clearLoaNickname, setLoaNickname } from '@/lib/staff-loa-discord';
import { sendLoaDm } from '@/lib/loa-notify';

const GREEN = 5763719;
const RED = 15548997;
const API = 'https://discord.com/api/v10';
export const STAFF_LOA_END_PREFIX = 'staffloa_end:';
export const isStaffLoaEndButton = (customId?: string | null) => !!customId && customId.startsWith(STAFF_LOA_END_PREFIX);

/** DMs the staff member the outcome of their LOA. Accepted ones carry an "End LOA now" button. Never throws. */
export async function dmStaffLoa(memberId: string, accepted: boolean, text: string, warnChannelId: string = STAFF_LOA_CHANNEL_ID): Promise<boolean> {
  const out = await sendLoaDm(memberId, {
    embeds: [{ title: accepted ? 'Your LOA was accepted' : 'Your LOA was declined', description: text, color: accepted ? GREEN : RED }],
    ...(accepted
      ? { components: [{ type: 1, components: [{ type: 2, style: 4, label: 'End LOA now', custom_id: `${STAFF_LOA_END_PREFIX}${memberId}` }] }] }
      : {}),
  });
  if (!out.ok) {
    const why = out.code === 50007 ? 'their DMs are closed' : out.error ?? 'unknown error';
    await postMessage(warnChannelId, { allowed_mentions: { parse: [] }, content: `⚠️ Could not DM <@${memberId}> about their LOA: ${why}.` }).catch(() => null);
  }
  return out.ok;
}

/** The "End LOA now" button on the DM. Only the member it belongs to can use it. Run it in the background after answering with { type: 6 }. */
export async function runStaffLoaEnd(i: any): Promise<void> {
  const clicker: string | undefined = i.user?.id ?? i.member?.user?.id;
  const memberId = String(i.data?.custom_id ?? '').slice(STAFF_LOA_END_PREFIX.length);
  let ok = false;
  let message = 'That LOA is not yours, so nothing was changed.';
  try {
    if (clicker && clicker === memberId) {
      const cleared = await clearLoaNickname(memberId);
      ok = true;
      message = `Your LOA has ended. Welcome back!${cleared ? ' Your nickname has been restored.' : ' I could not restore your nickname - please remove [LOA] yourself.'}`;
      await postMessage(STAFF_LOA_CHANNEL_ID, { allowed_mentions: { parse: [] }, content: `↩️ <@${memberId}> ended their LOA early.${cleared ? '' : ' (Nickname could not be restored.)'}` }).catch(() => null);
    }
  } catch (e) {
    console.error('Ending the staff LOA from a DM failed:', e);
    message = 'Something went wrong, so nothing was changed. Ask a manager to remove [LOA] from your name.';
  }
  const res = await fetch(`${API}/webhooks/${i.application_id}/${i.token}/messages/@original`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ embeds: [{ title: ok ? 'LOA ended' : 'LOA not changed', description: message, color: ok ? 9807270 : RED }], components: [], allowed_mentions: { parse: [] } }),
  });
  if (res.status !== 200) console.error('Discord rejected the staff LOA DM update:', res.status, await res.text().catch(() => ''));
}

const ephemeral = (content: string) => ({ type: 4, data: { content, flags: 64, allowed_mentions: { parse: [] } } });

/**
 * Handles the Accept / Decline buttons on a staff LOA request.
 * Call it from your Discord interactions route AFTER the signature check:
 *
 *   const staffLoa = await handleStaffLoaInteraction(interaction);
 *   if (staffLoa) return NextResponse.json(staffLoa);
 *
 * Returns null when the interaction is not one of ours.
 */
export async function handleStaffLoaInteraction(i: any, defer?: (work: Promise<unknown>) => void): Promise<object | null> {
  const customId: string = i?.data?.custom_id ?? '';
  if (i?.type !== 3 || !customId.startsWith('staffloa:')) return null;

  const [, action, divKey, memberId] = customId.split(':'); // staffloa:accept:met:<discord id>
  // "dev" = a test request posted from the Developer panel's Test lab: developers can decide it (even their own), no nickname change.
  const isDevTest = divKey === 'dev';
  const division = isDevTest
    ? ({ key: 'dev', label: 'Dev test', channelId: '', approverRoleIds: [] } as unknown as StaffLoaDivision)
    : STAFF_LOA_DIVISIONS.find((d) => d.key === divKey);
  if (!division || (action !== 'accept' && action !== 'decline')) return ephemeral('That button is not recognised.');

  const clicker = i.member?.user?.id as string | undefined;
  const roles: string[] = i.member?.roles ?? [];
  if (isDevTest) {
    if (!roles.some((r) => DEVELOPER_ROLE_IDS.includes(r))) return ephemeral('Only developers can decide a test request.');
  } else if (!roles.some((r) => division.approverRoleIds.includes(r))) {
    return ephemeral(`Only ${division.label} Gold or Silver can do that.`);
  }
  if (!isDevTest && clicker === memberId) return ephemeral('You cannot decide your own LOA. Ask another commander.');

  const accepted = action === 'accept';
  let nicknameNote = '';
  if (accepted && !isDevTest) {
    const ok = await setLoaNickname(memberId);
    nicknameNote = ok ? ' Nickname updated.' : ' (Could not change their nickname - do it manually.)';
  }

  const status = `${accepted ? '✅ Accepted' : '❌ Declined'} by <@${clicker}> (${division.label})`;
  const original = i.message?.embeds?.[0] ?? {};
  const embed = {
    ...original,
    color: accepted ? GREEN : RED,
    fields: [...(original.fields ?? []).filter((f: any) => f.name !== 'Status'), { name: 'Status', value: status }],
  };

  // Short, non-pinging note in the staff LOA channel so the log shows the outcome too.
  if (!isDevTest) postMessage(STAFF_LOA_CHANNEL_ID, {
    allowed_mentions: { parse: [] },
    content: `${accepted ? '✅' : '❌'} <@${memberId}>'s ${division.label} LOA was ${accepted ? 'accepted' : 'declined'} by <@${clicker}>.${nicknameNote}`,
  }).catch(() => null);

  // DM the member the outcome (in the background so Discord is answered inside its 3 seconds).
  const field = (n: string) => (original.fields ?? []).find((f: any) => f.name === n)?.value as string | undefined;
  const when = field('From') && field('To') ? ` (${field('From')} → ${field('To')})` : '';
  const dm = dmStaffLoa(
    memberId,
    accepted,
    accepted
      ? `Your ${division.label} LOA${when} was accepted by <@${clicker}>.${accepted && !isDevTest && !nicknameNote.includes('Could not') ? ' [LOA] has been added to your name.' : ''}\n\nBack early? Press the button. Otherwise remove [LOA] from your name when you return.`
      : `Your ${division.label} LOA${when} was declined by <@${clicker}>. Speak to your command team if you want to know why.`,
    isDevTest ? i.channel_id : undefined,
  ).catch(() => false);
  if (defer) defer(dm);

  // type 7 = edit the original message: new status, buttons removed, role ping text cleared.
  return { type: 7, data: { content: '', embeds: [embed], components: [], allowed_mentions: { parse: [] } } };
}
