import { supabaseAdmin } from '@/lib/portal';
import { defaultVcLabel, trainingVcName } from '@/lib/training-departments';
import type { Training } from '@/lib/portal-types';

const API = 'https://discord.com/api/v10';
const headers = () => ({ Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' });

/** The name a training's room gets while it runs, e.g. "🚨 DND CED Training 🚨". */
export const roomNameFor = (t: Pick<Training, 'title' | 'vc_label'>) => trainingVcName(t.vc_label?.trim() || defaultVcLabel(t.title));

async function getChannelName(channelId: string): Promise<string | null> {
  try {
    const res = await fetch(`${API}/channels/${channelId}`, { headers: headers(), cache: 'no-store' });
    return res.ok ? (((await res.json()) as { name?: string }).name ?? null) : null;
  } catch {
    return null;
  }
}

async function renameChannel(channelId: string, name: string): Promise<boolean> {
  try {
    const res = await fetch(`${API}/channels/${channelId}`, {
      method: 'PATCH',
      headers: headers(),
      body: JSON.stringify({ name }),
    });
    if (!res.ok) console.error('Training room rename failed:', res.status, await res.text().catch(() => ''));
    return res.ok;
  } catch (err) {
    console.error('Training room rename error:', err);
    return false;
  }
}

/** Renames the training's room to its DND name (remembers the old name so it can be put back). Never throws. */
export async function applyTrainingRoomName(t: Training): Promise<boolean> {
  if (!t.room_id || !process.env.DISCORD_BOT_TOKEN) return false;
  const original = t.room_original_name ?? (await getChannelName(t.room_id));
  if (!(await renameChannel(t.room_id, roomNameFor(t)))) return false;
  await supabaseAdmin.from('trainings').update({ room_renamed: true, room_original_name: original }).eq('id', t.id);
  return true;
}

/**
 * Sets (or clears, with an empty string) the voice channel STATUS, the small line shown under a voice channel's name.
 * The bot needs the "Set Voice Channel Status" permission on the training rooms. Never throws.
 */
async function setVoiceStatus(channelId: string, status: string): Promise<boolean> {
  try {
    const res = await fetch(`${API}/channels/${channelId}/voice-status`, {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({ status: status.slice(0, 500) }),
    });
    if (!res.ok) console.error('Voice status update failed (give the bot "Set Voice Channel Status"):', res.status, await res.text().catch(() => ''));
    return res.ok;
  } catch (err) {
    console.error('Voice status error:', err);
    return false;
  }
}

/** The instructor joined: the room's status becomes the training's title (e.g. "CED Training"). */
export async function applyTrainingRoomStatus(t: Training): Promise<boolean> {
  if (!t.room_id || !process.env.DISCORD_BOT_TOKEN) return false;
  if (!(await setVoiceStatus(t.room_id, t.title))) return false;
  await supabaseAdmin.from('trainings').update({ room_status_set: true }).eq('id', t.id);
  return true;
}

/** Puts the room's old name back once the training is over. Never throws. */
export async function restoreTrainingRoomName(t: Training): Promise<boolean> {
  if (!t.room_id || !process.env.DISCORD_BOT_TOKEN) return false;
  const ok = t.room_original_name ? await renameChannel(t.room_id, t.room_original_name) : true;
  if (t.room_status_set) await setVoiceStatus(t.room_id, ''); // clear the training title from the room
  if (ok) await supabaseAdmin.from('trainings').update({ room_renamed: false, room_status_set: false }).eq('id', t.id);
  return ok;
}
