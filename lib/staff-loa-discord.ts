import { STAFF_LOA_NICKNAME_PREFIX } from '@/lib/staff-loa';

// Nickname changes for staff LOA. Needs DISCORD_BOT_TOKEN and DISCORD_GUILD_ID, and the bot needs
// "Manage Nicknames" with its role ABOVE the staff member's top role (Discord never lets a bot rename the server owner).
const API = 'https://discord.com/api/v10';
const headers = () => ({ Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' });

async function currentName(userId: string): Promise<string | null> {
  const guild = process.env.DISCORD_GUILD_ID;
  if (!guild || !process.env.DISCORD_BOT_TOKEN) return null;
  const res = await fetch(`${API}/guilds/${guild}/members/${userId}`, { headers: headers(), cache: 'no-store' });
  if (!res.ok) return null;
  const m = await res.json();
  return m.nick || m.user?.global_name || m.user?.username || '';
}

async function setNick(userId: string, nick: string | null): Promise<boolean> {
  const res = await fetch(`${API}/guilds/${process.env.DISCORD_GUILD_ID}/members/${userId}`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({ nick }),
  });
  return res.ok;
}

/** "Name" -> "[LOA] Name" (32 character Discord limit). Returns false if it could not be changed. */
export async function setLoaNickname(userId: string): Promise<boolean> {
  try {
    const name = await currentName(userId);
    if (name === null) return false;
    if (name.startsWith(STAFF_LOA_NICKNAME_PREFIX)) return true;
    return await setNick(userId, (STAFF_LOA_NICKNAME_PREFIX + name).slice(0, 32));
  } catch {
    return false;
  }
}

/** "[LOA] Name" -> "Name". Use this when the LOA ends. */
export async function clearLoaNickname(userId: string): Promise<boolean> {
  try {
    const name = await currentName(userId);
    if (name === null) return false;
    if (!name.startsWith(STAFF_LOA_NICKNAME_PREFIX)) return true;
    return await setNick(userId, name.slice(STAFF_LOA_NICKNAME_PREFIX.length) || null);
  } catch {
    return false;
  }
}
