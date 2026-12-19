/**
 * Extra roles that are given automatically, on top of the main role, whenever someone is whitelisted.
 * Call grantWhitelistAddOnRoles(discordId) right after the whitelist role has been given.
 */
export const WHITELIST_ADDON_ROLE_IDS = ['1583863200120569999', '1546539630093013103'] as const;

const GUILD_ID = () => process.env.DISCORD_GUILD_ID || process.env.GUILD_ID || '';

/** Adds both add-on roles. Never throws: returns which roles went on and which failed, so whitelisting itself is never blocked. */
export async function grantWhitelistAddOnRoles(discordId: string): Promise<{ added: string[]; failed: string[] }> {
  const result = { added: [] as string[], failed: [] as string[] };
  const token = process.env.DISCORD_BOT_TOKEN;
  const guild = GUILD_ID();
  if (!token || !guild || !/^\d{17,20}$/.test(discordId)) {
    console.error('Whitelist add-on roles skipped: missing DISCORD_BOT_TOKEN / DISCORD_GUILD_ID or a bad user id.');
    return { added: [], failed: [...WHITELIST_ADDON_ROLE_IDS] };
  }

  for (const roleId of WHITELIST_ADDON_ROLE_IDS) {
    try {
      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        const res = await fetch(`https://discord.com/api/v10/guilds/${guild}/members/${discordId}/roles/${roleId}`, {
          method: 'PUT',
          headers: { Authorization: `Bot ${token}`, 'X-Audit-Log-Reason': encodeURIComponent('Whitelisted via portal') },
        });
        if (res.status === 429) {
          const wait = ((await res.json().catch(() => ({}))) as { retry_after?: number }).retry_after ?? 1;
          await new Promise((r) => setTimeout(r, wait * 1000 + 200));
          continue;
        }
        ok = res.ok; // 204 = added (also 204 if they already had it)
        if (!ok) console.error(`Could not add role ${roleId} to ${discordId}: ${res.status} ${await res.text().catch(() => '')}`);
        break;
      }
      (ok ? result.added : result.failed).push(roleId);
    } catch (err) {
      console.error(`Could not add role ${roleId} to ${discordId}:`, err);
      result.failed.push(roleId);
    }
  }
  return result;
}

const MAX_ADDS_PER_RUN = 40; // keeps a run inside Discord's rate limits; the rest are picked up on the next run

export interface WhitelistSyncResult {
  checked: number;
  whitelisted: number;
  granted: number;
  failed: number;
  more: boolean;
}

/**
 * Finds everyone who has the whitelist role and gives them any add-on role they are missing. Run it every minute
 * or so (app/api/cron/whitelist-roles): it works however someone got whitelisted (portal, bot command, by hand).
 * Needs WHITELIST_ROLE_ID, DISCORD_GUILD_ID, DISCORD_BOT_TOKEN and the bot's "Server Members Intent" switched on.
 */
export async function syncWhitelistAddOnRoles(whitelistRoleId = process.env.WHITELIST_ROLE_ID ?? ''): Promise<WhitelistSyncResult> {
  const result: WhitelistSyncResult = { checked: 0, whitelisted: 0, granted: 0, failed: 0, more: false };
  const token = process.env.DISCORD_BOT_TOKEN;
  const guild = GUILD_ID();
  if (!token || !guild || !/^\d{17,20}$/.test(whitelistRoleId)) {
    throw new Error('Set WHITELIST_ROLE_ID, DISCORD_GUILD_ID and DISCORD_BOT_TOKEN.');
  }

  const missing: string[] = [];
  let after = '0';
  for (let page = 0; page < 50; page++) {
    const res = await fetch(`https://discord.com/api/v10/guilds/${guild}/members?limit=1000&after=${after}`, { headers: { Authorization: `Bot ${token}` } });
    if (!res.ok) throw new Error(`Could not list members: ${res.status} ${await res.text().catch(() => '')} (is the Server Members Intent on?)`);
    const members = (await res.json()) as { user: { id: string; bot?: boolean }; roles: string[] }[];
    for (const m of members) {
      result.checked++;
      if (m.user.bot || !m.roles.includes(whitelistRoleId)) continue;
      result.whitelisted++;
      if (WHITELIST_ADDON_ROLE_IDS.some((r) => !m.roles.includes(r))) missing.push(m.user.id);
    }
    if (members.length < 1000) break;
    after = members[members.length - 1].user.id;
  }

  result.more = missing.length > MAX_ADDS_PER_RUN;
  for (const id of missing.slice(0, MAX_ADDS_PER_RUN)) {
    const r = await grantWhitelistAddOnRoles(id); // PUT is a no-op for a role they already have
    result.granted += r.failed.length ? 0 : 1;
    result.failed += r.failed.length ? 1 : 0;
  }
  return result;
}
