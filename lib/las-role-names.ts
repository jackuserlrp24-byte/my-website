import { LAS_ROLES } from '@/lib/las-training';

/** The LAS roles' real names from Discord, keyed by role key. Empty if Discord can't be reached. */
export async function lasRoleNames(): Promise<Record<string, string>> {
  const guild = process.env.DISCORD_GUILD_ID;
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!guild || !token) return {};
  try {
    const res = await fetch(`https://discord.com/api/v10/guilds/${guild}/roles`, {
      headers: { Authorization: `Bot ${token}` },
      next: { revalidate: 300 },
    });
    if (!res.ok) return {};
    const byId = new Map(((await res.json()) as { id: string; name: string }[]).map((r) => [r.id, r.name]));
    return Object.fromEntries(LAS_ROLES.filter((r) => byId.has(r.roleId)).map((r) => [r.key, byId.get(r.roleId) as string]));
  } catch {
    return {};
  }
}
