import { supabaseAdmin } from '@/lib/portal';
import { DIVISIONS_CHANNEL_ID, deleteMessage, editMessage, postMessage } from '@/lib/discord';
import { civApplicationsPayload, divisionsMaintenancePayload, divisionsPayload, lasApplicationsPayload } from '@/lib/embeds';
import { CIV_APPLICATIONS_CHANNEL_ID, LAS_APPLICATIONS_CHANNEL_ID } from '@/lib/training-config';
import { getMaintenance } from '@/lib/maintenance';
import type { Division } from '@/lib/portal-types';

const SETTING_KEY = 'divisions_message';

/**
 * Rebuilds the open/closed embed from the database and edits the existing
 * Discord message in place. If there is no message yet (or it was deleted),
 * a new one is posted and remembered.
 */
/** Edits the saved status message in place, or posts a new one (and remembers it) if it is missing. */
async function syncStatusMessage(settingKey: string, channelId: string, payload: object): Promise<boolean> {
  const { data: setting } = await supabaseAdmin.from('portal_settings').select('value').eq('key', settingKey).maybeSingle();
  const [savedChannel, savedMessage] = (setting?.value ?? '').split(':');
  if (savedMessage && savedChannel === channelId) {
    if (await editMessage(savedChannel, savedMessage, payload)) return true;
  }
  const messageId = await postMessage(channelId, payload);
  if (!messageId) return false;
  if (savedMessage && savedChannel && savedChannel !== channelId) await deleteMessage(savedChannel, savedMessage);
  await supabaseAdmin.from('portal_settings').upsert({ key: settingKey, value: `${channelId}:${messageId}`, updated_at: new Date().toISOString() });
  return true;
}

export async function syncDivisionsEmbed(): Promise<boolean> {
  const main = await syncMainDivisionsEmbed();
  // Civilian applications have their own status message in the recruitment-opportunities channel. Never blocks the main one.
  try {
    const { data: civ } = await supabaseAdmin.from('divisions').select('*').eq('department', 'CIV').order('sort_order', { ascending: true });
    await syncStatusMessage('civ_divisions_message', CIV_APPLICATIONS_CHANNEL_ID, civApplicationsPayload((civ ?? []) as Division[]));
  } catch (err) {
    console.error('CIV status message sync failed:', err);
  }
  // LAS recruitment has its own status message in the LAS recruitment channel. Never blocks the main one.
  try {
    const { data: las } = await supabaseAdmin.from('divisions').select('*').eq('department', 'LAS').order('sort_order', { ascending: true });
    await syncStatusMessage('las_divisions_message', LAS_APPLICATIONS_CHANNEL_ID, lasApplicationsPayload((las ?? []) as Division[]));
  } catch (err) {
    console.error('LAS status message sync failed:', err);
  }
  return main;
}

async function syncMainDivisionsEmbed(): Promise<boolean> {
  const { data: divisions } = await supabaseAdmin
    .from('divisions')
    .select('*')
    .order('department', { ascending: true })
    .order('sort_order', { ascending: true });

  // While Divisions (or the whole website) is under maintenance the Discord message says so instead of the open / closed list.
  const maintenance = await getMaintenance();
  const down = maintenance.site.on || maintenance.panels.divisions?.on;
  const payload = down
    ? divisionsMaintenancePayload(
        maintenance.panels.divisions?.on ? maintenance.panels.divisions.message : maintenance.site.message,
        (maintenance.panels.divisions?.on ? maintenance.panels.divisions.mode : maintenance.site.mode) === 'coming_soon'
      )
    : divisionsPayload((divisions ?? []) as Division[]);

  const { data: setting } = await supabaseAdmin
    .from('portal_settings')
    .select('value')
    .eq('key', SETTING_KEY)
    .maybeSingle();

  const [savedChannel, savedMessage] = (setting?.value ?? '').split(':');
  if (savedMessage && savedChannel === DIVISIONS_CHANNEL_ID) {
    if (await editMessage(savedChannel, savedMessage, payload)) return true;
  }

  const messageId = await postMessage(DIVISIONS_CHANNEL_ID, payload);
  if (!messageId) return false;

  // The message used to live in another channel: remove the old one so there is only ever one status message.
  if (savedMessage && savedChannel && savedChannel !== DIVISIONS_CHANNEL_ID) await deleteMessage(savedChannel, savedMessage);

  await supabaseAdmin
    .from('portal_settings')
    .upsert({ key: SETTING_KEY, value: `${DIVISIONS_CHANNEL_ID}:${messageId}`, updated_at: new Date().toISOString() });
  return true;
}
