import { supabaseAdmin } from '@/lib/portal';
import { banDmPayload, banMember, postMessage, sendDm } from '@/lib/discord';
import { queueGameAction } from '@/lib/game-actions';
import { BAN_LOG_CHANNEL_ID } from '@/lib/training-config';

export interface AnticheatDetection {
  id: string;
  discord_id: string;
  username: string | null;
  license: string | null;
  type: string;
  label: string | null;
  severity: 'ban' | 'strike';
  detail: string | null;
  action_taken: string | null;
  created_at: string;
}

const STRIKE_LIMIT = Number(process.env.ANTICHEAT_STRIKE_LIMIT || 3); // strikes inside the window = auto ban
const STRIKE_WINDOW_HOURS = Number(process.env.ANTICHEAT_STRIKE_WINDOW_HOURS || 24);
const ALSO_BAN_ON_DISCORD = process.env.ANTICHEAT_DISCORD_BAN === 'true';

const LABELS: Record<string, string> = {
  honeypot_event: 'Triggered a cheat-menu trap event',
  blacklisted_weapon: 'Blacklisted weapon',
  blacklisted_explosion: 'Blacklisted explosion',
  explosion_spam: 'Explosion spam',
  blacklisted_model: 'Spawned a blacklisted model',
  entity_spam: 'Entity spawn spam',
  clear_tasks: "Cleared another player's tasks",
  godmode: 'God mode',
  speedhack: 'Speed hack / noclip',
  invisible: 'Invisibility',
  damage_modifier: 'Weapon damage modifier',
  event_spam: 'Event spam',
};

const clip = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
const unix = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);

export async function getDetections(discordId: string, limit = 15): Promise<AnticheatDetection[]> {
  const { data } = await supabaseAdmin
    .from('anticheat_detections')
    .select('*')
    .eq('discord_id', discordId)
    .order('created_at', { ascending: false })
    .limit(limit);
  return (data ?? []) as AnticheatDetection[];
}

/** Embed for the appeal ticket (null when the player has no detections). */
export function detectionsEmbed(list: AnticheatDetection[]) {
  if (!list.length) return null;
  let out = '';
  for (const d of list) {
    const line = `**${d.label || d.type}** · <t:${unix(d.created_at)}:f> · ${d.severity === 'ban' ? 'instant ban' : 'strike'}\n> ${clip(d.detail, 160) || 'No detail'}\n`;
    if (out.length + line.length > 3700) break;
    out += line;
  }
  return { title: `ANTI-CHEAT DETECTIONS (${list.length})`, color: 15105570, description: out.trimEnd() };
}

export interface DetectionInput {
  discordId: string;
  username: string;
  license?: string;
  type: string;
  detail?: string;
  severity: 'ban' | 'strike';
}

/** Saves a detection. Instant-ban types ban straight away; strikes ban once the limit is reached inside the window. */
export async function handleDetection(input: DetectionInput): Promise<{ banned: boolean; strikes: number }> {
  const label = LABELS[input.type] ?? clip(input.type, 60);
  const detail = clip(input.detail, 400);

  const { error } = await supabaseAdmin.from('anticheat_detections').insert({
    discord_id: input.discordId,
    username: input.username,
    license: input.license || null,
    type: clip(input.type, 60),
    label,
    severity: input.severity,
    detail: detail || null,
  });
  if (error) console.error('anticheat_detections insert failed (run supabase/anticheat-setup.sql):', error.message);

  const since = new Date(Date.now() - STRIKE_WINDOW_HOURS * 3600_000).toISOString();
  const { count } = await supabaseAdmin
    .from('anticheat_detections')
    .select('id', { count: 'exact', head: true })
    .eq('discord_id', input.discordId)
    .gte('created_at', since);
  const strikes = count ?? 0;

  const shouldBan = input.severity === 'ban' || strikes >= STRIKE_LIMIT;
  if (!shouldBan) return { banned: false, strikes };

  // Do not ban twice for a burst of detections.
  const { data: recent } = await supabaseAdmin
    .from('moderation_logs')
    .select('id')
    .eq('discord_id', input.discordId)
    .eq('action_type', 'BAN')
    .like('reason', '[Anti-Cheat]%')
    .gte('created_at', new Date(Date.now() - 60_000).toISOString())
    .limit(1);
  if (recent?.length) return { banned: true, strikes };

  const reason =
    input.severity === 'ban'
      ? `${label}${detail ? ` (${detail})` : ''}`
      : `Reached ${strikes} anti-cheat strikes in ${STRIKE_WINDOW_HOURS}h - latest: ${label}`;

  await supabaseAdmin.from('moderation_logs').insert({
    discord_id: input.discordId,
    username: input.username,
    action_type: 'BAN',
    reason: `[Anti-Cheat] ${reason}`,
    moderator_name: 'Anti-Cheat',
  });

  // In-game ban list (collected by CO-StaffMenu). 0 hours = permanent, same as a staff ban.
  const q = await queueGameAction({
    action: 'ban',
    targetDiscordId: input.discordId,
    targetName: input.username,
    reason: `[Anti-Cheat] ${reason}`,
    durationHours: 0,
    requestedBy: 'Anti-Cheat',
  });
  if (!q.ok) console.error('Could not queue the anti-cheat ban for the game server.');

  if (ALSO_BAN_ON_DISCORD) await banMember(input.discordId, `[Anti-Cheat] ${reason}`);

  const dmSent = await sendDm(input.discordId, banDmPayload(`[Anti-Cheat] ${reason}`)); // includes the appeal link
  await supabaseAdmin.from('anticheat_detections').update({ action_taken: 'banned' }).eq('discord_id', input.discordId).gte('created_at', since);

  await postMessage(BAN_LOG_CHANNEL_ID, {
    embeds: [
      {
        title: 'ANTI-CHEAT BAN',
        color: 15548997,
        fields: [
          { name: 'Player', value: `<@${input.discordId}> (${input.username})`, inline: true },
          { name: 'Detection', value: label, inline: true },
          { name: 'Strikes (24h)', value: String(strikes), inline: true },
          ...(detail ? [{ name: 'Detail', value: detail.slice(0, 1000) }] : []),
          { name: 'Player notified', value: dmSent ? 'Yes (DM with appeal link)' : 'No (DMs closed)', inline: true },
        ],
        timestamp: new Date().toISOString(),
      },
    ],
    allowed_mentions: { parse: [] },
  });

  return { banned: true, strikes };
}
