import { postMessage } from '@/lib/discord';
import { STAFF_LOA_CHANNEL_ID, STAFF_LOA_DIVISIONS } from '@/lib/staff-loa';
import { setLoaNickname } from '@/lib/staff-loa-discord';

const GREEN = 5763719;
const RED = 15548997;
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
export async function handleStaffLoaInteraction(i: any): Promise<object | null> {
  const customId: string = i?.data?.custom_id ?? '';
  if (i?.type !== 3 || !customId.startsWith('staffloa:')) return null;

  const [, action, divKey, memberId] = customId.split(':'); // staffloa:accept:met:<discord id>
  const division = STAFF_LOA_DIVISIONS.find((d) => d.key === divKey);
  if (!division || (action !== 'accept' && action !== 'decline')) return ephemeral('That button is not recognised.');

  const clicker = i.member?.user?.id as string | undefined;
  const roles: string[] = i.member?.roles ?? [];
  if (!roles.some((r) => division.approverRoleIds.includes(r))) {
    return ephemeral(`Only ${division.label} Gold or Silver can do that.`);
  }
  if (clicker === memberId) return ephemeral('You cannot decide your own LOA. Ask another commander.');

  const accepted = action === 'accept';
  let nicknameNote = '';
  if (accepted) {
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
  postMessage(STAFF_LOA_CHANNEL_ID, {
    allowed_mentions: { parse: [] },
    content: `${accepted ? '✅' : '❌'} <@${memberId}>'s ${division.label} LOA was ${accepted ? 'accepted' : 'declined'} by <@${clicker}>.${nicknameNote}`,
  }).catch(() => null);

  // type 7 = edit the original message: new status, buttons removed, role ping text cleared.
  return { type: 7, data: { content: '', embeds: [embed], components: [], allowed_mentions: { parse: [] } } };
}
