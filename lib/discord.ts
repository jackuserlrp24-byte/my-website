import { CIV_APPLICATIONS_CHANNEL_ID, LOG_CHANNEL_ID } from '@/lib/training-config';
import { PORTAL_URL } from '@/lib/portal';

const API = 'https://discord.com/api/v10';

// Channel IDs. Set these in your env to post somewhere other than the patrols channel.
const FALLBACK_CHANNEL = '1532786346920247398';
export const TRAININGS_CHANNEL_ID = process.env.DISCORD_TRAININGS_CHANNEL_ID || '1546539630093013103';
// The Division Application Status message lives here. (Own variable name so an old DISCORD_DIVISIONS_CHANNEL_ID on your host can't override it.)
export const DIVISIONS_CHANNEL_ID = process.env.PORTAL_DIVISIONS_CHANNEL_ID || '1571517865406763149';
// Every log goes to the one log channel (see LOG_CHANNEL_ID in lib/training-config.ts).
export const APPLICATIONS_LOG_CHANNEL_ID = LOG_CHANNEL_ID;
export const APPEAL_LOG_CHANNEL_ID = LOG_CHANNEL_ID;
/** CIV (Trained Civilian) applications go to the recruitment-opportunities channel; everything else to the main log channel. */
export const applicationsLogChannel = (department?: string | null) =>
  String(department ?? '').toUpperCase() === 'CIV' ? CIV_APPLICATIONS_CHANNEL_ID : LOG_CHANNEL_ID;

function headers() {
  return {
    Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`,
    'Content-Type': 'application/json',
  };
}

export async function postMessage(channelId: string, payload: object): Promise<string | null> {
  if (!process.env.DISCORD_BOT_TOKEN) return null;
  try {
    const res = await fetch(`${API}/channels/${channelId}/messages`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      console.error('Discord post failed:', res.status, await res.text());
      return null;
    }
    return (await res.json()).id as string;
  } catch (err) {
    console.error('Discord post error:', err);
    return null;
  }
}

export async function editMessage(channelId: string, messageId: string, payload: object): Promise<boolean> {
  if (!process.env.DISCORD_BOT_TOKEN) return false;
  try {
    const res = await fetch(`${API}/channels/${channelId}/messages/${messageId}`, {
      method: 'PATCH',
      headers: headers(),
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteMessage(channelId: string, messageId: string): Promise<void> {
  if (!process.env.DISCORD_BOT_TOKEN) return;
  await fetch(`${API}/channels/${channelId}/messages/${messageId}`, {
    method: 'DELETE',
    headers: headers(),
  }).catch(() => {});
}

export async function logEmbed(
  title: string,
  description: string,
  fields: { name: string; value: string; inline?: boolean }[],
  color = 5793266,
  channelId: string = APPLICATIONS_LOG_CHANNEL_ID
) {
  await postMessage(channelId, {
    embeds: [{ title, description, color, fields, timestamp: new Date().toISOString() }],
    allowed_mentions: { parse: [] },
  });
}

/** Sends a DM. Returns false if the user has DMs closed or the call fails. */
export async function sendDm(userId: string, payload: object): Promise<boolean> {
  if (!process.env.DISCORD_BOT_TOKEN) return false;
  try {
    const ch = await fetch(`${API}/users/@me/channels`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ recipient_id: userId }),
    });
    if (!ch.ok) return false;
    const { id } = await ch.json();
    const res = await fetch(`${API}/channels/${id}/messages`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function addGuildRole(userId: string, roleId: string): Promise<boolean> {
  const guild = process.env.DISCORD_GUILD_ID;
  if (!process.env.DISCORD_BOT_TOKEN || !guild) return false;
  try {
    const res = await fetch(`${API}/guilds/${guild}/members/${userId}/roles/${roleId}`, {
      method: 'PUT',
      headers: headers(),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// ---- Moderation helpers (staff panel) ----
type ModResult = { ok: boolean; status: number };

async function modCall(method: string, path: string, reason: string, body?: object): Promise<ModResult> {
  const guild = process.env.DISCORD_GUILD_ID;
  if (!process.env.DISCORD_BOT_TOKEN || !guild) return { ok: false, status: 0 };
  try {
    const res = await fetch(`${API}/guilds/${guild}${path}`, {
      method,
      headers: { ...headers(), 'X-Audit-Log-Reason': encodeURIComponent(reason).slice(0, 500) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export const kickMember = (userId: string, reason: string) => modCall('DELETE', `/members/${userId}`, reason);
export const banMember = (userId: string, reason: string) =>
  modCall('PUT', `/bans/${userId}`, reason, { delete_message_seconds: 0 });
export const unbanMember = (userId: string, reason: string) => modCall('DELETE', `/bans/${userId}`, reason);
/** Discord timeout. minutes = 0 clears it. Discord caps timeouts at 28 days. */
export const timeoutMember = (userId: string, minutes: number, reason: string) =>
  modCall('PATCH', `/members/${userId}`, reason, {
    communication_disabled_until: minutes > 0 ? new Date(Date.now() + Math.min(minutes, 28 * 24 * 60) * 60_000).toISOString() : null,
  });

/** Reads a member's raw server nickname (null = none). Returns undefined if they are not in the server. */
export async function getMemberNick(userId: string): Promise<string | null | undefined> {
  const guild = process.env.DISCORD_GUILD_ID;
  if (!process.env.DISCORD_BOT_TOKEN || !guild) return undefined;
  try {
    const res = await fetch(`${API}/guilds/${guild}/members/${userId}`, { headers: headers(), cache: 'no-store' });
    if (!res.ok) return undefined;
    const m = await res.json();
    return (m.nick as string | null) ?? null;
  } catch {
    return undefined;
  }
}

/** Sets (or clears with null) a member's server nickname. Needs the Manage Nicknames permission; can't touch the server owner or higher roles. */
export async function setMemberNickname(userId: string, nick: string | null): Promise<boolean> {
  const guild = process.env.DISCORD_GUILD_ID;
  if (!process.env.DISCORD_BOT_TOKEN || !guild) return false;
  try {
    const res = await fetch(`${API}/guilds/${guild}/members/${userId}`, {
      method: 'PATCH',
      headers: headers(),
      body: JSON.stringify({ nick }),
    });
    if (!res.ok) console.error('Nickname change failed:', res.status, await res.text());
    return res.ok;
  } catch {
    return false;
  }
}

export interface GuildMemberLite {
  id: string;
  name: string;
  username: string;
  avatarUrl: string;
  roles: string[];
}

function toLite(m: { nick?: string; roles?: string[]; user?: { id: string; username: string; global_name?: string; avatar?: string } }): GuildMemberLite | null {
  if (!m.user) return null;
  return {
    id: m.user.id,
    name: m.nick || m.user.global_name || m.user.username,
    username: m.user.username,
    avatarUrl: m.user.avatar
      ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=64`
      : 'https://cdn.discordapp.com/embed/avatars/0.png',
    roles: Array.isArray(m.roles) ? m.roles : [],
  };
}

export async function getGuildMember(userId: string): Promise<GuildMemberLite | null> {
  const guild = process.env.DISCORD_GUILD_ID;
  if (!process.env.DISCORD_BOT_TOKEN || !guild) return null;
  try {
    const res = await fetch(`${API}/guilds/${guild}/members/${userId}`, { headers: headers(), cache: 'no-store' });
    return res.ok ? toLite(await res.json()) : null;
  } catch {
    return null;
  }
}

export async function searchGuildMembers(query: string): Promise<GuildMemberLite[]> {
  const guild = process.env.DISCORD_GUILD_ID;
  if (!process.env.DISCORD_BOT_TOKEN || !guild) return [];
  try {
    const res = await fetch(`${API}/guilds/${guild}/members/search?query=${encodeURIComponent(query)}&limit=8`, {
      headers: headers(),
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const list = (await res.json()) as Parameters<typeof toLite>[0][];
    return list.map(toLite).filter((m): m is GuildMemberLite => !!m);
  } catch {
    return [];
  }
}


/** The Discord server ban for a user (null if they are not banned there). */
export async function getGuildBan(userId: string): Promise<{ reason: string | null } | null> {
  const guild = process.env.DISCORD_GUILD_ID;
  if (!process.env.DISCORD_BOT_TOKEN || !guild) return null;
  try {
    const res = await fetch(`${API}/guilds/${guild}/bans/${userId}`, { headers: headers(), cache: 'no-store' });
    if (!res.ok) return null;
    const b = await res.json();
    return { reason: b.reason ?? null };
  } catch {
    return null;
  }
}

/** Creates a text channel only the listed roles + the bot can see. */
export async function createPrivateChannel(opts: {
  name: string;
  topic?: string;
  parentId?: string;
  staffRoleIds: string[];
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const guild = process.env.DISCORD_GUILD_ID;
  const botId = process.env.DISCORD_CLIENT_ID; // a bot's user id is its application id
  if (!process.env.DISCORD_BOT_TOKEN || !guild) return { ok: false, error: 'Bot token / guild id not configured.' };

  const VIEW = 1024, SEND = 2048, EMBED = 16384, ATTACH = 32768, HISTORY = 65536;
  const allow = String(VIEW | SEND | EMBED | ATTACH | HISTORY);

  const overwrites = [
    { id: guild, type: 0, allow: '0', deny: String(VIEW) }, // @everyone cannot see it
    ...(botId ? [{ id: botId, type: 1, allow, deny: '0' }] : []),
    ...Array.from(new Set(staffRoleIdsClean(opts.staffRoleIds))).map((id) => ({ id, type: 0, allow, deny: '0' })),
  ];

  try {
    const res = await fetch(`${API}/guilds/${guild}/channels`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        name: opts.name.slice(0, 100),
        type: 0,
        topic: opts.topic?.slice(0, 1000),
        ...(opts.parentId ? { parent_id: opts.parentId } : {}),
        permission_overwrites: overwrites,
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      console.error('createPrivateChannel failed:', res.status, text);
      return {
        ok: false,
        error:
          res.status === 403
            ? 'The bot needs the Manage Channels permission.'
            : `Discord refused to create the ticket channel (${res.status}).`,
      };
    }
    return { ok: true, id: (await res.json()).id as string };
  } catch (err) {
    console.error('createPrivateChannel error:', err);
    return { ok: false, error: 'Could not reach Discord.' };
  }
}

const staffRoleIdsClean = (ids: string[]) => ids.filter((i) => /^\d{17,20}$/.test(i));


// ---- Rejoin invites (sent when someone is unbanned) ----

/**
 * Creates a fresh single-use invite that expires in 7 days.
 * Channel used: DISCORD_INVITE_CHANNEL_ID, else the server's rules / system channel, else the first text channel.
 * Falls back to DISCORD_INVITE_URL (a permanent invite you set in env) if the bot cannot create one.
 * The bot needs the "Create Invite" permission.
 */
export async function createRejoinInvite(): Promise<string | null> {
  const guild = process.env.DISCORD_GUILD_ID;
  const fallback = process.env.DISCORD_INVITE_URL || null;
  if (!process.env.DISCORD_BOT_TOKEN || !guild) return fallback;

  try {
    let channelId = process.env.DISCORD_INVITE_CHANNEL_ID || '';

    if (!channelId) {
      const g = await fetch(`${API}/guilds/${guild}`, { headers: headers(), cache: 'no-store' });
      if (g.ok) {
        const info = await g.json();
        channelId = info.rules_channel_id || info.system_channel_id || '';
      }
    }
    if (!channelId) {
      const list = await fetch(`${API}/guilds/${guild}/channels`, { headers: headers(), cache: 'no-store' });
      if (list.ok) {
        const chans = (await list.json()) as { id: string; type: number; position: number }[];
        channelId = chans.filter((c) => c.type === 0).sort((a, b) => a.position - b.position)[0]?.id ?? '';
      }
    }
    if (!channelId) return fallback;

    const res = await fetch(`${API}/channels/${channelId}/invites`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ max_age: 7 * 24 * 3600, max_uses: 1, unique: true, temporary: false }),
    });
    if (!res.ok) {
      console.error('createRejoinInvite failed:', res.status, await res.text());
      return fallback;
    }
    const { code } = (await res.json()) as { code: string };
    return `https://discord.gg/${code}`;
  } catch (err) {
    console.error('createRejoinInvite error:', err);
    return fallback;
  }
}

/**
 * DMs a player that they were unbanned, with a brand-new invite link if they are not currently in the server.
 * DMs can fail (closed DMs, or no shared server while banned) - callers should also show the link somewhere else.
 */
export async function sendUnbanNotice(
  userId: string,
  opts: { title: string; description: string; note?: string }
): Promise<{ dmSent: boolean; inviteUrl: string | null }> {
  const alreadyInServer = !!(await getGuildMember(userId));
  const inviteUrl = alreadyInServer ? null : await createRejoinInvite();

  const dmSent = await sendDm(userId, {
    embeds: [
      {
        title: opts.title,
        description: inviteUrl
          ? `${opts.description}\n\nUse the button below (or this link) to rejoin the server:\n${inviteUrl}\n*Single-use link - it expires in 7 days.*`
          : alreadyInServer
          ? `${opts.description}\n\nYou are still in the Discord server, so no new invite is needed.`
          : opts.description,
        color: 5763719,
        fields: opts.note ? [{ name: 'Staff note', value: opts.note.slice(0, 1000) }] : [],
        footer: { text: 'Central Operations' },
        timestamp: new Date().toISOString(),
      },
    ],
    ...(inviteUrl ? { components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Rejoin the server', url: inviteUrl }] }] } : {}),
  });

  return { dmSent, inviteUrl };
}

/** The ban DM: reason + a clickable appeal link (text link and a button). */
export function banDmPayload(reason: string) {
  const url = `${PORTAL_URL}/appeal`;
  return {
    embeds: [
      {
        title: 'You have been banned from Central Operations',
        description: `**Reason:** ${reason}\n\nIf you think your ban was a mistake or unfair, you can apply for an appeal:\n[Central Operations Ban Appeal](${url})`,
        color: 15548997,
        footer: { text: 'Central Operations' },
        timestamp: new Date().toISOString(),
      },
    ],
    components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Central Operations Ban Appeal', url }] }],
  };
}

/** The timeout DM: reason + length + a clickable staff action appeal link (text link and a button). */
export function timeoutDmPayload(reason: string, lengthText: string) {
  const url = `${PORTAL_URL}/appeal?type=timeout`;
  return {
    embeds: [
      {
        title: 'You have been timed out in Central Operations',
        description: `**Length:** ${lengthText}\n**Reason:** ${reason}\n\nIf you think this was a mistake or unfair, you can appeal it:\n[Central Operations Staff Action Appeal](${url})`,
        color: 10181046,
        footer: { text: 'Central Operations' },
        timestamp: new Date().toISOString(),
      },
    ],
    components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Staff Action Appeal', url }] }],
  };
}

/** Like deleteMessage, but tells you whether the message is gone (a 404 counts as gone). */
export async function deleteMessageChecked(channelId: string, messageId: string): Promise<boolean> {
  if (!process.env.DISCORD_BOT_TOKEN) return false;
  try {
    const res = await fetch(`${API}/channels/${channelId}/messages/${messageId}`, {
      method: 'DELETE',
      headers: headers(),
    });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

export interface ChannelMessageLite {
  id: string;
  authorId: string | null;
  referencesId: string | null; // the message this one replies to, if any
}

/** Newest-first page of a channel's messages (max 100). Pass `before` to go further back. */
export async function listChannelMessages(channelId: string, before?: string): Promise<ChannelMessageLite[]> {
  if (!process.env.DISCORD_BOT_TOKEN) return [];
  try {
    const url = `${API}/channels/${channelId}/messages?limit=100${before ? `&before=${before}` : ''}`;
    const res = await fetch(url, { headers: headers() });
    if (!res.ok) return [];
    const rows = (await res.json()) as {
      id: string;
      author?: { id?: string };
      message_reference?: { message_id?: string };
    }[];
    return rows.map((m) => ({
      id: m.id,
      authorId: m.author?.id ?? null,
      referencesId: m.message_reference?.message_id ?? null,
    }));
  } catch {
    return [];
  }
}

/** The bot's own Discord user ID (used to only ever delete the bot's own replies). */
export async function getBotUserId(): Promise<string | null> {
  if (!process.env.DISCORD_BOT_TOKEN) return null;
  try {
    const res = await fetch(`${API}/users/@me`, { headers: headers() });
    if (!res.ok) return null;
    return ((await res.json()) as { id?: string }).id ?? null;
  } catch {
    return null;
  }
}

/**
 * Which voice channel a member is in right now: the channel ID, null if they are not in voice,
 * or undefined if Discord could not tell us (so callers never act on a guess).
 */
export async function getVoiceChannelId(userId: string): Promise<string | null | undefined> {
  const guild = process.env.DISCORD_GUILD_ID;
  if (!process.env.DISCORD_BOT_TOKEN || !guild) return undefined;
  try {
    const res = await fetch(`${API}/guilds/${guild}/voice-states/${userId}`, { headers: headers(), cache: 'no-store' });
    if (res.status === 404) return null; // not connected to voice
    if (!res.ok) return undefined;
    return ((await res.json()) as { channel_id?: string | null }).channel_id ?? null;
  } catch {
    return undefined;
  }
}


/** Discord snowflake -> when the message was sent (ms). */
const snowflakeMs = (id: string) => Number((BigInt(id) >> BigInt(22)) + BigInt(1420070400000));

/**
 * Deletes everything in a channel (needs the bot's Manage Messages permission). Messages under 14 days old go in bulk
 * (one request per 100); older ones can only be deleted one at a time, so at most `maxOld` of those per run.
 * Returns how many messages were removed and, if something went wrong, why.
 */
export async function clearChannelMessages(channelId: string, maxOld = 15): Promise<{ removed: number; error: string | null }> {
  if (!process.env.DISCORD_BOT_TOKEN) return { removed: 0, error: 'no bot token' };
  let removed = 0;
  let error: string | null = null;
  let oldLeft = maxOld;
  const cutoff = Date.now() - 13.5 * 24 * 3600 * 1000;

  for (let page = 0; page < 6; page++) {
    let msgs: ChannelMessageLite[] = [];
    try {
      const res = await fetch(`${API}/channels/${channelId}/messages?limit=100`, { headers: headers() });
      if (!res.ok) {
        error = `could not read the channel (Discord ${res.status}) - the bot needs View Channel + Read Message History`;
        break;
      }
      const rows = (await res.json()) as { id: string }[];
      msgs = rows.map((m) => ({ id: m.id, authorId: null, referencesId: null }));
    } catch (e) {
      error = `could not read the channel: ${String(e)}`;
      break;
    }
    if (!msgs.length) break;

    const recent = msgs.filter((m) => snowflakeMs(m.id) > cutoff).map((m) => m.id);
    const old = msgs.filter((m) => snowflakeMs(m.id) <= cutoff).map((m) => m.id);
    let progress = 0;

    if (recent.length >= 2) {
      try {
        const res = await fetch(`${API}/channels/${channelId}/messages/bulk-delete`, {
          method: 'POST',
          headers: headers(),
          body: JSON.stringify({ messages: recent }),
        });
        if (res.ok) {
          removed += recent.length;
          progress += recent.length;
        } else {
          error = `Discord refused the delete (${res.status}) - give the bot the Manage Messages permission in the patrol channel`;
          console.error('Bulk delete failed:', res.status, await res.text());
        }
      } catch (e) {
        error = `delete failed: ${String(e)}`;
      }
    } else if (recent.length === 1) {
      if (await deleteMessageChecked(channelId, recent[0])) {
        removed++;
        progress++;
      } else error = 'Discord refused the delete - give the bot the Manage Messages permission in the patrol channel';
    }

    for (const id of old) {
      if (oldLeft <= 0) break;
      oldLeft--;
      if (await deleteMessageChecked(channelId, id)) {
        removed++;
        progress++;
      }
      await new Promise((r) => setTimeout(r, 350));
    }
    if (!progress || error) break; // nothing more could be removed
    if (msgs.length < 100 && recent.length + old.length === msgs.length && oldLeft > 0) break; // that was the last page
  }
  return { removed, error };
}
