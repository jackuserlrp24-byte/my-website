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
