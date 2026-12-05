import { MANAGEMENT_ROLE_IDS, supabaseAdmin } from '@/lib/portal';
import { BRONZE_ROLE_ID, DEV_ROLE_ID, GOLD_ROLE_ID, LAS_GOLD_ROLE_ID, OWNERSHIP_ROLE_IDS, SILVER_ROLE_ID } from '@/lib/training-config';
import { CIV_COMMAND_ROLE_ID, LFB_COMMAND_ROLE_ID } from '@/lib/departments';
import { LAS_RANKS } from '@/lib/las-ranks';

const API = 'https://discord.com/api/v10';

export interface RosterMember {
  id: string;
  name: string;
  avatarUrl: string;
  rpName: string | null;
  collar: string | null;
  roleNames: string[];
}
export interface RosterGroup {
  key: string;
  label: string;
  members: RosterMember[];
}
/** One top-level dropdown. Opening it shows its categories (each one a dropdown of its own). */
export interface RosterSection {
  key: string;
  label: string;
  groups: RosterGroup[];
  count: number; // people in the section (counted once each)
}

// Met Police COMMAND roster only. Rank roles, most senior first (the order people are sorted in).
const RANKS: { id: string; label: string }[] = [
  { id: '1533021612738089110', label: 'Commissioner' },
  { id: '1533021613388464128', label: 'Deputy Commissioner' },
  { id: '1533021613962956820', label: 'Assistant Commissioner' },
  { id: '1533021614524989500', label: 'Deputy Assistant Commissioner' },
  { id: '1533021615095414784', label: 'Commander' },
  { id: GOLD_ROLE_ID, label: 'Gold Command' },
  { id: SILVER_ROLE_ID, label: 'Silver Command' },
  { id: BRONZE_ROLE_ID, label: 'Bronze Command' },
].filter((r) => !!r.id);

// Division command teams. Someone who is on a division's command team is listed under that division
// (under every division they command), with their rank shown beside their name.
const DIVISIONS: { key: string; label: string; id: string }[] = [
  { key: 'frontline', label: 'Frontline Command Team', id: '1532843318197747872' },
  { key: 'mo8', label: 'MO8 Command Team', id: '1532843930176196788' },
  { key: 'mo7', label: 'MO7 Command Team', id: '1532843862165422313' },
  { key: 'mo3', label: 'MO3 Command Team', id: '1532843695815135443' },
  { key: 'mo2', label: 'MO2 Command Team', id: '1532843761732681820' },
  { key: 'mo19', label: 'MO19 Command Team', id: '1532845445993468034' },
];

// London Ambulance Service categories. A person is listed under every category they hold, with their LAS rank beside them.
const LAS_CATEGORIES: { key: string; label: string; id: string }[] = [
  { key: 'las-gold', label: 'Gold Command', id: LAS_GOLD_ROLE_ID },
  { key: 'las-command', label: 'LAS Command Team', id: '1545761296606036028' },
  { key: 'las-mact', label: 'MACT Command Team', id: '1556757496461402203' },
  { key: 'las-heart', label: 'HEART Command Team', id: '1545761433592135690' },
  { key: 'las-hems', label: 'HEMS Command Team', id: '1545761524407336980' },
];

const envList = (v: string | undefined) => (v || '').split(',').map((x) => x.trim()).filter(Boolean);

// Senior Leadership Team categories. A person is listed under the first one they match (top = first), not several.
const MASTER_ROLE_ID = '1497557905275224149'; // listed under Ownership
const SLT_CATEGORIES: { key: string; label: string; ids: string[] }[] = [
  { key: 'slt-ownership', label: 'Ownership', ids: [MASTER_ROLE_ID, ...OWNERSHIP_ROLE_IDS] },
  { key: 'slt-management', label: 'Management', ids: MANAGEMENT_ROLE_IDS.filter((r) => r !== MASTER_ROLE_ID && !OWNERSHIP_ROLE_IDS.includes(r)) },
  { key: 'slt-developer', label: 'Developer', ids: [DEV_ROLE_ID] },
];

// London Fire Brigade, with Civ Operations as a category under it.
//   LFB / Civ have no "member" role in the code yet: set DISCORD_LFB_MEMBER_ROLE_ID / DISCORD_CIV_MEMBER_ROLE_ID in Vercel
//   (comma-separate several IDs). Their command roles are included automatically.
const LFB_CATEGORIES: { key: string; label: string; ids: string[] }[] = [
  { key: 'lfb-main', label: 'London Fire Brigade', ids: [...envList(process.env.DISCORD_LFB_MEMBER_ROLE_ID), LFB_COMMAND_ROLE_ID] },
  { key: 'lfb-civ', label: 'Civ Operations', ids: [...envList(process.env.DISCORD_CIV_MEMBER_ROLE_ID), CIV_COMMAND_ROLE_ID] },
];

interface RawMember {
  nick?: string | null;
  roles?: string[];
  user?: { id: string; username: string; global_name?: string | null; avatar?: string | null; bot?: boolean };
}

async function discord<T>(path: string): Promise<{ ok: boolean; status: number; data: T | null }> {
  try {
    const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` }, cache: 'no-store' });
    return { ok: res.ok, status: res.status, data: res.ok ? ((await res.json()) as T) : null };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

export async function getRoster(): Promise<{ sections: RosterSection[]; total: number; error: string | null }> {
  const guild = process.env.DISCORD_GUILD_ID;
  if (!process.env.DISCORD_BOT_TOKEN || !guild) return { sections: [], total: 0, error: 'DISCORD_BOT_TOKEN / DISCORD_GUILD_ID are not set.' };

  // Members come in pages of 1000. This needs the "Server Members Intent" switched on for the bot.
  const members: RawMember[] = [];
  let after = '0';
  for (let page = 0; page < 10; page++) {
    const r = await discord<RawMember[]>(`/guilds/${guild}/members?limit=1000&after=${after}`);
    if (!r.ok || !r.data) {
      if (page === 0) {
        return {
          sections: [],
          total: 0,
          error:
            r.status === 403
              ? 'Discord refused the member list. Turn on "Server Members Intent" for the bot in the Discord Developer Portal (Bot > Privileged Gateway Intents), then reload.'
              : `Could not load the member list from Discord (status ${r.status}).`,
        };
      }
      break;
    }
    members.push(...r.data);
    if (r.data.length < 1000) break;
    after = r.data[r.data.length - 1].user?.id ?? after;
  }

  // RP name / collar number from the whitelist table (silently skipped if unavailable)
  const rp = new Map<string, { rp_name: string | null; collar_number: string | null }>();
  try {
    const { data } = await supabaseAdmin.from('user_whitelists').select('discord_id, rp_name, collar_number').limit(5000);
    for (const w of data ?? []) rp.set(String(w.discord_id), { rp_name: w.rp_name ?? null, collar_number: w.collar_number != null ? String(w.collar_number) : null });
  } catch {}

  const groups: RosterGroup[] = [
    { key: 'gold', label: 'Gold Command', members: [] },
    ...DIVISIONS.map((d) => ({ key: d.key, label: d.label, members: [] as RosterMember[] })),
  ];
  const rankIndex = (roles: string[]) => {
    const i = RANKS.findIndex((r) => roles.includes(r.id));
    return i < 0 ? 99 : i;
  };
  const sortKey = new Map<string, number>();

  for (const m of members) {
    if (!m.user || m.user.bot) continue;
    const roles = m.roles ?? [];
    const rank = rankIndex(roles);
    const divs = DIVISIONS.filter((d) => roles.includes(d.id));
    if (rank === 99 && divs.length === 0) continue; // not command: not on this roster

    const w = rp.get(m.user.id);
    const entry: RosterMember = {
      id: m.user.id,
      name: m.nick || m.user.global_name || m.user.username,
      avatarUrl: m.user.avatar ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=64` : 'https://cdn.discordapp.com/embed/avatars/0.png',
      rpName: w?.rp_name ?? null,
      collar: w?.collar_number ?? null,
      roleNames: rank === 99 ? [] : [RANKS[rank].label],
    };
    sortKey.set(m.user.id, rank);
    // Otherwise under their division(s). Someone with a rank but no division command role is not listed.
    // Gold Command holders go in the Gold Command category only (wherever else they might also sit).
    if (roles.includes(GOLD_ROLE_ID)) groups[0].members.push(entry);
    else for (const d of divs) groups[1 + DIVISIONS.indexOf(d)].members.push(entry);
  }
  // Most senior rank first, then by name.
  for (const g of groups) g.members.sort((a, b) => (sortKey.get(a.id) ?? 99) - (sortKey.get(b.id) ?? 99) || a.name.localeCompare(b.name));

  // ---- London Ambulance Service ----
  const lasGroups: RosterGroup[] = LAS_CATEGORIES.map((c) => ({ key: c.key, label: c.label, members: [] }));
  const lasKey = new Map<string, number>();
  for (const m of members) {
    if (!m.user || m.user.bot) continue;
    const roles = m.roles ?? [];
    // LAS Gold Command holders are listed under Gold Command only, not in the other LAS categories.
    const cats = roles.includes(LAS_GOLD_ROLE_ID)
      ? LAS_CATEGORIES.filter((c) => c.key === 'las-gold')
      : LAS_CATEGORIES.filter((c) => c.id && roles.includes(c.id));
    if (cats.length === 0) continue;
    const best = LAS_RANKS.filter((r) => roles.includes(r.id)).sort((a, b) => a.level - b.level)[0]; // level 0 = most senior
    const w = rp.get(m.user.id);
    const entry: RosterMember = {
      id: m.user.id,
      name: m.nick || m.user.global_name || m.user.username,
      avatarUrl: m.user.avatar ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=64` : 'https://cdn.discordapp.com/embed/avatars/0.png',
      rpName: w?.rp_name ?? null,
      collar: w?.collar_number ?? null,
      roleNames: best ? [best.name] : [],
    };
    lasKey.set(m.user.id, best ? best.level : 99);
    for (const c of cats) lasGroups[LAS_CATEGORIES.indexOf(c)].members.push(entry);
  }
  for (const g of lasGroups) g.members.sort((a, b) => (lasKey.get(a.id) ?? 99) - (lasKey.get(b.id) ?? 99) || a.name.localeCompare(b.name));

  // ---- Senior Leadership Team + London Fire Brigade (simple role-based categories) ----
  const byRoles = (defs: { key: string; label: string; ids: string[] }[], exclusive = false): RosterGroup[] => {
    const out: RosterGroup[] = defs.map((d) => ({ key: d.key, label: d.label, members: [] }));
    for (const m of members) {
      if (!m.user || m.user.bot) continue;
      const roles = m.roles ?? [];
      const w = rp.get(m.user.id);
      const entry: RosterMember = {
        id: m.user.id,
        name: m.nick || m.user.global_name || m.user.username,
        avatarUrl: m.user.avatar ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=64` : 'https://cdn.discordapp.com/embed/avatars/0.png',
        rpName: w?.rp_name ?? null,
        collar: w?.collar_number ?? null,
        roleNames: [],
      };
      const hits = defs.map((d, i) => (d.ids.filter(Boolean).some((id) => roles.includes(id)) ? i : -1)).filter((i) => i >= 0);
      for (const i of exclusive ? hits.slice(0, 1) : hits) out[i].members.push(entry);
    }
    for (const g of out) g.members.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  };
  const sltGroups = byRoles(SLT_CATEGORIES, true);
  const lfbGroups = byRoles(LFB_CATEGORIES);

  const unique = (gs: RosterGroup[]) => new Set(gs.flatMap((g) => g.members.map((m) => m.id))).size;
  const sections: RosterSection[] = [
    { key: 'slt', label: 'Senior Leadership Team', groups: sltGroups, count: unique(sltGroups) },
    { key: 'met', label: 'Metropolitan Police', groups, count: unique(groups) },
    { key: 'las', label: 'London Ambulance Service', groups: lasGroups, count: unique(lasGroups) },
    { key: 'lfb', label: 'London Fire Brigade', groups: lfbGroups, count: unique(lfbGroups) },
  ];
  return { sections, total: members.filter((m) => !m.user?.bot).length, error: null };
}
