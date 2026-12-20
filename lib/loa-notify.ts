/**
 * Everything the LOA system sends to Discord (DMs to the member + posts in the LOA log channel) goes through here.
 *
 *  - Quiet hours: between 21:00 and 07:00 London time every message is sent with Discord's "suppress notifications"
 *    flag, so nobody's phone buzzes. The message still arrives normally.
 *  - Errors are logged with Discord's real answer (and a failed DM is reported back to the caller) instead of being
 *    swallowed, so "the bot didn't DM me" can actually be diagnosed.
 *  - It does not rely on lib/discord.ts, so it behaves the same whatever that file does.
 */
const API = 'https://discord.com/api/v10';
// Read lazily: on Cloudflare Workers process.env can be empty when the module first loads, which made every DM fail.
const getToken = () => process.env.DISCORD_BOT_TOKEN;
const getGuildId = () => process.env.DISCORD_GUILD_ID;

/** Discord message flag: no push / sound notification for this message. */
export const SUPPRESS_NOTIFICATIONS = 1 << 12;
export const QUIET_FROM_HOUR = 21; // 9pm
export const QUIET_UNTIL_HOUR = 7; // 7am

/** True from 21:00 until 07:00 London time. */
export function isQuietHours(now: Date = new Date()): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hour12: false }).format(now)) % 24;
  return hour >= QUIET_FROM_HOUR || hour < QUIET_UNTIL_HOUR;
}

const headers = () => ({ Authorization: `Bot ${getToken()}`, 'Content-Type': 'application/json' });
const withQuiet = (payload: Record<string, unknown>) => ({
  ...payload,
  allowed_mentions: { parse: [] },
  ...(isQuietHours() ? { flags: SUPPRESS_NOTIFICATIONS } : {}),
});

export interface SendResult {
  ok: boolean;
  /** Discord error code, e.g. 50007 = "Cannot send messages to this user" (their DMs are closed). */
  code?: number;
  error?: string;
}

async function failure(what: string, res: Response): Promise<SendResult> {
  const text = await res.text().catch(() => '');
  let code: number | undefined;
  try { code = JSON.parse(text).code; } catch {}
  console.error(`[loa] ${what} failed: HTTP ${res.status} ${text}`);
  return { ok: false, code, error: `HTTP ${res.status}${code ? ` / Discord code ${code}` : ''}` };
}

/** DM a member as the bot. Opens the DM channel first, then posts. Never throws. */
export async function sendLoaDm(userId: string, payload: Record<string, unknown>): Promise<SendResult> {
  if (!getToken()) {
    console.error('[loa] DISCORD_BOT_TOKEN is not set - cannot DM');
    return { ok: false, error: 'DISCORD_BOT_TOKEN missing' };
  }
  try {
    const ch = await fetch(`${API}/users/@me/channels`, { method: 'POST', headers: headers(), body: JSON.stringify({ recipient_id: userId }) });
    if (!ch.ok) return failure('opening the DM channel', ch);
    const { id } = (await ch.json()) as { id: string };
    const res = await fetch(`${API}/channels/${id}/messages`, { method: 'POST', headers: headers(), body: JSON.stringify(withQuiet(payload)) });
    if (!res.ok) return failure('sending the DM', res);
    return { ok: true };
  } catch (e) {
    console.error('[loa] DM threw:', e);
    return { ok: false, error: String(e) };
  }
}

/** Post in a channel (the LOA log). Never throws. */
export async function postLoaLog(channelId: string, payload: Record<string, unknown>): Promise<SendResult> {
  if (!getToken()) return { ok: false, error: 'DISCORD_BOT_TOKEN missing' };
  try {
    const res = await fetch(`${API}/channels/${channelId}/messages`, { method: 'POST', headers: headers(), body: JSON.stringify(withQuiet(payload)) });
    if (!res.ok) return failure('posting to the LOA log channel', res);
    return { ok: true };
  } catch (e) {
    console.error('[loa] log post threw:', e);
    return { ok: false, error: String(e) };
  }
}

// ---------- Which command team is this person in? ----------

/**
 * Met / LAS / LFB / Civ Command are told apart by their Discord role. The role is found by NAME (it must contain
 * "command" plus Met / LAS / LFB / Civ). If your roles are named differently, set the role id in an env var instead:
 * LOA_ROLE_MET, LOA_ROLE_LAS, LOA_ROLE_LFB, LOA_ROLE_CIV.
 */
const TEAMS: { label: string; env: string; test: RegExp }[] = [
  { label: 'Met Command', env: 'LOA_ROLE_MET', test: /\bmet\b|metropolitan/i },
  { label: 'LAS Command', env: 'LOA_ROLE_LAS', test: /\blas\b|ambulance/i },
  { label: 'LFB Command', env: 'LOA_ROLE_LFB', test: /\blfb\b|fire/i },
  { label: 'Civ Command', env: 'LOA_ROLE_CIV', test: /\bciv(ilian)?\b/i },
];

let roleCache: { at: number; names: Map<string, string> } | null = null;
async function roleNames(): Promise<Map<string, string>> {
  if (roleCache && Date.now() - roleCache.at < 10 * 60_000) return roleCache.names;
  const res = await fetch(`${API}/guilds/${getGuildId()}/roles`, { headers: headers() });
  if (!res.ok) throw new Error(`roles HTTP ${res.status}`);
  const names = new Map<string, string>(((await res.json()) as { id: string; name: string }[]).map((r) => [r.id, r.name]));
  roleCache = { at: Date.now(), names };
  return names;
}

/** "Met Command" / "LAS Command" / "LFB Command" / "Civ Command", or null if they are none of those (or it can't be checked). */
export async function commandTeamOf(discordId: string): Promise<string | null> {
  if (!getToken() || !getGuildId()) return null;
  try {
    const res = await fetch(`${API}/guilds/${getGuildId()}/members/${discordId}`, { headers: headers() });
    if (!res.ok) return null;
    const roleIds = ((await res.json()) as { roles?: string[] }).roles ?? [];
    const names = await roleNames();
    for (const t of TEAMS) {
      const byId = process.env[t.env];
      if (byId && roleIds.includes(byId)) return t.label;
      if (!byId && roleIds.some((id) => { const n = names.get(id) ?? ''; return /command/i.test(n) && t.test.test(n); })) return t.label;
    }
  } catch (e) {
    console.error('[loa] could not work out the command team:', e);
  }
  return null;
}
