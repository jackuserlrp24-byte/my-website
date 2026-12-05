'use server';

import { revalidatePath } from 'next/cache';
import { getPortalUser, supabaseAdmin, MANAGEMENT_ROLE_IDS } from '@/lib/portal';
import {
  banMember,
  getGuildMember,
  kickMember,
  timeoutMember,
  postMessage,
  searchGuildMembers,
  sendDm,
  banDmPayload,
  sendUnbanNotice,
  unbanMember,
  type GuildMemberLite,
} from '@/lib/discord';
import { GOLD_ROLE_ID, moderationLogChannel } from '@/lib/training-config';
import { WORLD_ACTION_LABELS, queueGameAction, queueWorldAction } from '@/lib/game-actions';
import { getAop, saveAop } from '@/lib/aop';
import { AOP_AREAS, formatAop } from '@/lib/aop-config';
import type { ActionResult, GameAction, ModerationAction, ModerationLog, WorldActionKind } from '@/lib/portal-types';

// Warn / kick / ban logs go to the moderation channel only (never the role request channel).
const fail = (message: string): ActionResult => ({ ok: false, message });

const COLOURS: Record<ModerationAction, number> = {
  NOTE: 5793266,
  WARN: 16705372,
  KICK: 15105570,
  BAN: 15548997,
  UNBAN: 5763719,
  TIMEOUT: 10181046,
  UNTIMEOUT: 1752220,
};

export async function searchMembers(query: string): Promise<GuildMemberLite[]> {
  const user = await getPortalUser();
  if (!user?.canStaff) return [];
  const q = query.trim().replace(/[<@!>]/g, '');
  if (q.length < 2) return [];

  if (/^\d{17,20}$/.test(q)) {
    const m = await getGuildMember(q);
    return m ? [m] : [{ id: q, name: 'Not in server', username: q, avatarUrl: 'https://cdn.discordapp.com/embed/avatars/0.png', roles: [] }];
  }

  const found = new Map<string, GuildMemberLite>();
  (await searchGuildMembers(q)).forEach((m) => found.set(m.id, m));

  // Also match RP name / collar number from the whitelist so staff can search by character.
  for (const id of await whitelistIds(q, null)) {
    if (!found.has(id)) {
      const m = await getGuildMember(id);
      if (m) found.set(m.id, m);
    }
  }
  return Array.from(found.values()).slice(0, 10);
}

/** Discord IDs from the whitelist whose RP name or collar number matches. Each lookup runs on its own, so one failing
 *  (e.g. ilike on a numeric collar column) can never wipe out the others. */
async function whitelistIds(rpOrQuery: string, collarRaw: string | null): Promise<string[]> {
  const safe = rpOrQuery.replace(/[%,()\\]/g, '').trim();
  const ids = new Set<string>();
  const run = async (q: PromiseLike<{ data: { discord_id?: string | null }[] | null }>) => {
    try {
      const { data } = await q;
      for (const row of data ?? []) if (row.discord_id) ids.add(String(row.discord_id));
    } catch {}
  };
  const t = () => supabaseAdmin.from('user_whitelists').select('discord_id');
  const jobs: Promise<void>[] = [];
  if (safe.length >= 2) jobs.push(run(t().ilike('rp_name', `%${safe}%`).limit(5)));
  // "[102MR] J.Costin" -> collar 102. Works for a numeric column and for a text one.
  const digits = (collarRaw ?? safe).match(/^\[?\s*(\d{1,6})/)?.[1];
  if (digits) jobs.push(run(t().eq('collar_number', digits).limit(5)));
  if (collarRaw && collarRaw.replace(/\W/g, '').length >= 2) jobs.push(run(t().ilike('collar_number', `%${collarRaw.replace(/[%,()\\]/g, '')}%`).limit(5)));
  await Promise.all(jobs);
  return Array.from(ids);
}

const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Finds the Discord member behind an in-game name such as "[102MR] J.Costin".
 * The in-game name IS their Discord server nickname, and Discord's member search only matches the START of a
 * nickname, so the full name is searched first. Then the collar number, the RP name, the whitelist, and finally
 * people who were moderated under that name before.
 */
export async function resolveInGamePlayer(gameName: string): Promise<{
  members: GuildMemberLite[];
  exact: boolean;
  fallbackName: string;
}> {
  const user = await getPortalUser();
  if (!user?.canStaff) return { members: [], exact: false, fallbackName: gameName };

  const full = String(gameName ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (full.length < 2) return { members: [], exact: false, fallbackName: full };

  const m = full.match(/^\[([^\]]+)\]\s*(.*)$/);
  const collarRaw = m ? m[1].trim() : null;
  const rp = (m ? m[2] : full).trim() || full;
  const digits = collarRaw?.match(/\d+/)?.[0] ?? null;
  // Also extract surname / last word (e.g. "J.Costin" -> "Costin")
  const surname = rp.split(/[\s.]+/).filter(Boolean).pop() ?? rp;

  const found = new Map<string, GuildMemberLite>();
  const add = (list: GuildMemberLite[]) => list.forEach((x) => found.set(x.id, x));

  const searches = [searchGuildMembers(full)];
  if (collarRaw) searches.push(searchGuildMembers(`[${collarRaw}`));
  if (digits && digits !== collarRaw) searches.push(searchGuildMembers(`[${digits}`));
  if (rp !== full) searches.push(searchGuildMembers(rp));
  if (surname.length >= 3 && surname !== rp) searches.push(searchGuildMembers(surname));

  (await Promise.all(searches)).forEach(add);

  for (const id of (await whitelistIds(rp, collarRaw)).slice(0, 6)) {
    if (!found.has(id)) {
      const g = await getGuildMember(id);
      if (g) found.set(g.id, g);
    }
  }

  // Fallback: check prior moderation_logs by RP name or surname
  if (!found.size) {
    try {
      const safeTerm = (surname.length >= 3 ? surname : rp).replace(/[%,()\\]/g, '');
      const { data } = await supabaseAdmin
        .from('moderation_logs')
        .select('discord_id, username')
        .ilike('username', `%${safeTerm}%`)
        .order('created_at', { ascending: false })
        .limit(20);
      const seen = new Set<string>();
      for (const row of data ?? []) {
        const id = String(row.discord_id ?? '');
        if (!/^\d{17,20}$/.test(id) || seen.has(id) || seen.size >= 5) continue;
        seen.add(id);
        const g = await getGuildMember(id);
        found.set(
          id,
          g ?? {
            id,
            name: row.username || id,
            username: id,
            avatarUrl: 'https://cdn.discordapp.com/embed/avatars/0.png',
            roles: [],
          }
        );
      }
    } catch {}
  }

  const score = (g: GuildMemberLite) => {
    const n = norm(g.name);
    if (n === norm(full)) return 100;
    let sc = 0;
    if (norm(rp) && n.includes(norm(rp))) sc += 40;
    if (norm(surname) && surname.length >= 3 && n.includes(norm(surname))) sc += 20;
    if (digits && n.includes(digits)) sc += 20;
    return sc;
  };
  const ranked = Array.from(found.values()).sort((a, b) => score(b) - score(a)).slice(0, 8);
  const exact = ranked.length > 0 && (score(ranked[0]) >= 100 || (ranked.length === 1 && score(ranked[0]) >= 40) || (score(ranked[0]) >= 60 && score(ranked[1] ?? ranked[0]) < 60));
  return { members: exact ? [ranked[0]] : ranked, exact, fallbackName: full };
}

/** History by Discord ID. With no valid ID (an unlinked in-game player) it falls back to matching the logged name. */
export async function getHistory(discordId: string, name?: string): Promise<ModerationLog[]> {
  const user = await getPortalUser();
  if (!user?.canStaff) return [];
  const id = String(discordId ?? '').replace(/[<@!>]/g, '').trim();
  let q = supabaseAdmin.from('moderation_logs').select('*');
  if (/^\d{17,20}$/.test(id)) {
    q = q.eq('discord_id', id);
  } else {
    const safe = String(name ?? '').replace(/[%,()\\]/g, '').trim().slice(0, 80);
    if (safe.length < 2) return [];
    q = q.ilike('username', `%${safe}%`);
  }
  const { data } = await q.order('created_at', { ascending: false }).limit(50);
  return (data ?? []) as ModerationLog[];
}

export async function getGameActions(): Promise<GameAction[]> {
  const user = await getPortalUser();
  if (!user?.canStaff) return [];
  const { data } = await supabaseAdmin
    .from('game_actions')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(12);
  return (data ?? []) as GameAction[];
}

export async function takeAction(formData: FormData): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.canStaff) return fail('You do not have access to the staff panel.');

  const action = String(formData.get('action') ?? '').toUpperCase() as ModerationAction;
  const targetId = String(formData.get('targetId') ?? '').replace(/[<@!>]/g, '').trim();
  const reason = String(formData.get('reason') ?? '').trim().slice(0, 1500);

  // Where the action is applied: Discord, the FiveM server, or both. Notes are portal-only.
  const rawScope = String(formData.get('scope') ?? 'discord');
  const scope: 'discord' | 'game' | 'both' = rawScope === 'game' || rawScope === 'both' ? rawScope : 'discord';
  const toDiscord = action === 'NOTE' || isTimeout || scope !== 'game';
  const toGame = action !== 'NOTE' && !isTimeout && scope !== 'discord';
  const timeoutMinutes = Math.min(Math.max(Math.round(Number(formData.get('timeoutMinutes') ?? 0)) || 0, 0), 28 * 24 * 60);
  const isTimeout = action === 'TIMEOUT' || action === 'UNTIMEOUT';
  const banHours = Math.min(Math.max(Math.round(Number(formData.get('banHours') ?? 0)) || 0, 0), 24 * 365);

  if (!['NOTE', 'WARN', 'KICK', 'BAN', 'UNBAN', 'TIMEOUT', 'UNTIMEOUT'].includes(action)) return fail('Pick an action.');
  if (!/^\d{17,20}$/.test(targetId)) return fail('Select a member (or enter a valid Discord ID).');
  if (reason.length < (action === 'NOTE' ? 1 : 5)) return fail('Add a reason (at least 5 characters).');
  if (action !== 'NOTE' && action !== 'WARN' && !user.canModerate) {
    return fail('Only Gold Command and management can kick, ban, unban or time out.');
  }
  // Testing yourself: a WARN, or a KICK that only applies in the FiveM server, is allowed.
  // Anything that could remove you from Discord / ban you stays blocked.
  const isSelf = targetId === user.id;
  if (isSelf && isTimeout) return fail('You cannot time yourself out.');
  if (isSelf && !(action === 'WARN' || (action === 'KICK' && scope === 'game'))) {
    return fail('On yourself you can only WARN, or KICK with "Apply to" set to FiveM server only.');
  }

  const member = await getGuildMember(targetId);
  const targetName = member?.name ?? (String(formData.get('targetName') ?? '').slice(0, 80) || 'Unknown');

  // Gold Command is protected from kicks / bans. Management and Ownership CAN be kicked / banned
  // (only by someone who can moderate, and never yourself).
  if ((action === 'KICK' || action === 'BAN' || action === 'TIMEOUT') && member && !isSelf) {
    const isGold = !!GOLD_ROLE_ID && member.roles.includes(GOLD_ROLE_ID);
    const isMgmt = member.roles.some((r) => MANAGEMENT_ROLE_IDS.includes(r));
    if (isGold && !isMgmt) {
      return fail('You cannot kick, ban or time out Gold Command members.');
    }
  }
  if ((action === 'KICK' || isTimeout) && toDiscord && !member) return fail('That user is not in the Discord server.');
  if (action === 'TIMEOUT' && timeoutMinutes < 1) return fail('Pick a timeout length.');

  // DM first - once they are kicked or banned the bot can no longer reach them.
  const dmTitle: Partial<Record<ModerationAction, string>> = {
    WARN: 'You have received a warning',
    KICK: 'You have been kicked from Central Operations',
    BAN: 'You have been banned from Central Operations',
    TIMEOUT: 'You have been timed out',
  };
  let dmSent = false;
  if (action === 'BAN' && member) {
    // Bans (Discord or in-game only) always DM the appeal link.
    dmSent = await sendDm(targetId, banDmPayload(reason));
  } else if (dmTitle[action] && member && toDiscord) {
    dmSent = await sendDm(targetId, {
      embeds: [
        {
          title: dmTitle[action],
          description: `${action === 'TIMEOUT' ? `**Length:** ${timeoutMinutes >= 1440 && timeoutMinutes % 1440 === 0 ? `${timeoutMinutes / 1440} day(s)` : timeoutMinutes >= 60 && timeoutMinutes % 60 === 0 ? `${timeoutMinutes / 60}h` : `${timeoutMinutes}m`}\n` : ''}**Reason:** ${reason}`,
          color: COLOURS[action],
          footer: { text: 'Central Operations' },
          timestamp: new Date().toISOString(),
        },
      ],
    });
  }

  // Do the real Discord action.
  if (toDiscord && (action === 'KICK' || action === 'BAN' || action === 'UNBAN')) {
    const fn = action === 'KICK' ? kickMember : action === 'BAN' ? banMember : unbanMember;
    const res = await fn(targetId, `${action} by ${user.name} via portal: ${reason}`);
    if (!res.ok) {
      return fail(
        res.status === 403
          ? 'Discord refused. The bot needs Kick/Ban Members, and its role must be above that member.'
          : res.status === 404 && action === 'UNBAN'
          ? 'That user is not banned.'
          : `Discord action failed (${res.status || 'no response'}).`
      );
    }
  }

  if (isTimeout) {
    const res = await timeoutMember(targetId, action === 'TIMEOUT' ? timeoutMinutes : 0, `${action} by ${user.name} via portal: ${reason}`);
    if (!res.ok) {
      return fail(
        res.status === 403
          ? 'Discord refused. The bot needs Moderate Members, and its role must be above that member (admins cannot be timed out).'
          : `Discord timeout failed (${res.status || 'no response'}).`
      );
    }
  }

  // Unbanned on Discord -> DM them a brand-new invite so they can rejoin.
  let unbanDm: { dmSent: boolean; inviteUrl: string | null } | null = null;
  if (action === 'UNBAN' && toDiscord) {
    unbanDm = await sendUnbanNotice(targetId, {
      title: 'You have been unbanned from Central Operations',
      description: 'Your ban has been lifted.',
      note: reason,
    });
  }

  // Queue it for the FiveM server (picked up by the CO-StaffMenu resource within a few seconds).
  let gameQueued = false;
  if (toGame) {
    const q = await queueGameAction({
      action: action.toLowerCase() as 'warn' | 'kick' | 'ban' | 'unban',
      targetDiscordId: targetId,
      targetName,
      reason,
      durationHours: action === 'BAN' ? banHours : 0,
      requestedBy: user.name,
    });
    if (!q.ok) {
      return fail(
        toDiscord
          ? 'The Discord action went through, but it could not be queued for the game server. Have you run the latest supabase/full-setup.sql?'
          : 'Could not queue the in-game action. Have you run the latest supabase/full-setup.sql?'
      );
    }
    gameQueued = true;
  }

  const timeoutLabel = timeoutMinutes >= 1440 && timeoutMinutes % 1440 === 0 ? `${timeoutMinutes / 1440} day(s)` : timeoutMinutes >= 60 && timeoutMinutes % 60 === 0 ? `${timeoutMinutes / 60}h` : `${timeoutMinutes}m`;
  const where = scope === 'both' && action !== 'NOTE' ? 'Discord + In-game' : toGame ? 'In-game' : 'Discord';
  const lengthText = action === 'TIMEOUT' ? ` - ${timeoutLabel}` : toGame && action === 'BAN' ? (banHours > 0 ? ` - ${banHours >= 24 && banHours % 24 === 0 ? `${banHours / 24} day(s)` : `${banHours}h`}` : ' - permanent') : '';
  const loggedReason = action === 'NOTE' || (where === 'Discord' && action !== 'TIMEOUT') ? reason : `[${where}${lengthText}] ${reason}`;

  // Log it in the same table the Management > Moderation Logs tab uses.
  const { error } = await supabaseAdmin.from('moderation_logs').insert({
    discord_id: targetId,
    username: targetName,
    action_type: action,
    reason: loggedReason,
    moderator_name: user.name,
  });
  if (error) console.error('moderation_logs insert failed:', error);

  await postMessage(moderationLogChannel(action), {
    embeds: [
      {
        title: `STAFF ${action}`,
        color: COLOURS[action],
        fields: [
          { name: 'Member', value: `<@${targetId}> (${targetName})`, inline: true },
          { name: 'Staff', value: `${user.name} (<@${user.id}>)`, inline: true },
          { name: 'Reason', value: reason.slice(0, 1000) },
          ...(action !== 'NOTE' ? [{ name: 'Applied to', value: `${where}${lengthText}`, inline: true }] : []),
          ...(dmTitle[action] && toDiscord ? [{ name: 'DM delivered', value: dmSent ? 'Yes' : 'No', inline: true }] : []),
          ...(unbanDm ? [{ name: 'Rejoin invite', value: `${unbanDm.inviteUrl ? 'Created' : 'Not needed / unavailable'} · DM ${unbanDm.dmSent ? 'delivered' : 'not delivered'}`, inline: true }] : []),
        ],
        timestamp: new Date().toISOString(),
      },
    ],
    allowed_mentions: { parse: [] },
  });

  revalidatePath('/staff');
  revalidatePath('/staff/management');
  const done = { NOTE: 'Note added', WARN: 'Warning issued', KICK: 'Member kicked', BAN: 'Member banned', UNBAN: 'Member unbanned', TIMEOUT: 'Member timed out', UNTIMEOUT: 'Timeout removed' }[action];
  return {
    ok: true,
    message: `${done} and logged.${gameQueued ? ' Sent to the game server - it applies within a few seconds (see "In-game actions").' : ''}${unbanDm ? (unbanDm.inviteUrl ? ` New rejoin invite ${unbanDm.dmSent ? 'sent by DM' : 'created, but the DM could not be delivered - give them this link: ' + unbanDm.inviteUrl}.` : ' No new invite sent (already in server or bot lacks Create Invite).') : ''}${error ? ' (Warning: could not save to moderation_logs - check the table columns.)' : ''}`,
  };
}

// A revoked entry is kept (so there is still a record) but its reason is prefixed with this marker.
const REVOKED_RE = /^\[REVOKED by (.+?) on (.+?)\]\s*/;

/** Where a logged ban was applied, read back from the tag takeAction() puts in front of the reason. */
function banScope(reason: string): 'discord' | 'game' | 'both' {
  if (/^\[Discord \+ In-game/i.test(reason)) return 'both';
  if (/^\[In-game/i.test(reason)) return 'game';
  return 'discord';
}

/** Revokes a WARN (marks it revoked) or a BAN (unbans where it was applied, then marks it revoked) from a player's history. */
export async function revokeLog(logId: string | number): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.canStaff) return fail('You do not have access to the staff panel.');

  const { data, error } = await supabaseAdmin.from('moderation_logs').select('*').eq('id', logId).maybeSingle();
  if (error || !data) return fail('Could not find that history entry.');
  const entry = data as ModerationLog;

  if (REVOKED_RE.test(entry.reason ?? '')) return fail('That entry has already been revoked.');
  if (entry.action_type !== 'WARN' && entry.action_type !== 'BAN') return fail('Only warnings and bans can be revoked.');
  if (entry.action_type === 'BAN' && !user.canModerate) return fail('Only Gold Command and management can revoke a ban.');
  if (entry.action_type === 'WARN' && !user.canModerate && entry.moderator_name !== user.name) {
    return fail('You can only revoke warnings you issued yourself. Ask Gold Command or management for the others.');
  }

  const stamp = new Date().toLocaleDateString('en-GB', { timeZone: 'Europe/London', day: '2-digit', month: 'short', year: 'numeric' });
  const marked = `[REVOKED by ${user.name} on ${stamp}] ${entry.reason}`;
  const markEntry = () => supabaseAdmin.from('moderation_logs').update({ reason: marked }).eq('id', entry.id);

  if (entry.action_type === 'BAN') {
    const fd = new FormData();
    fd.set('action', 'UNBAN');
    fd.set('targetId', entry.discord_id);
    fd.set('targetName', entry.username ?? '');
    fd.set('reason', `Ban revoked from history (entry #${entry.id}).`);
    fd.set('scope', banScope(entry.reason));
    const r = await takeAction(fd); // unbans, DMs the rejoin invite, queues the in-game unban and logs an UNBAN entry
    if (!r.ok) return r;
    const { error: upErr } = await markEntry();
    revalidatePath('/staff');
    return { ok: true, message: `Ban revoked. ${r.message}${upErr ? ' (The original entry could not be marked as revoked.)' : ''}` };
  }

  const { error: upErr } = await markEntry();
  if (upErr) return fail('Could not revoke that warning. Try again.');

  await postMessage(moderationLogChannel('WARN'), {
    embeds: [
      {
        title: 'STAFF WARNING REVOKED',
        color: COLOURS.UNBAN,
        fields: [
          { name: 'Member', value: `<@${entry.discord_id}> (${entry.username ?? 'Unknown'})`, inline: true },
          { name: 'Revoked by', value: `${user.name} (<@${user.id}>)`, inline: true },
          { name: 'Original warning', value: `${entry.reason}`.slice(0, 900) + `\nIssued by ${entry.moderator_name ?? 'unknown'}` },
        ],
        timestamp: new Date().toISOString(),
      },
    ],
    allowed_mentions: { parse: [] },
  });

  revalidatePath('/staff');
  revalidatePath('/staff/management');
  return { ok: true, message: 'Warning revoked. It stays in the history, marked as revoked.' };
}

/** The AOP currently set for the game server (staff panel card). */
export async function getCurrentAop() {
  const user = await getPortalUser();
  if (!user?.canStaff) return null;
  return getAop();
}

/** Sets the AOP from the staff panel. The FiveM server picks it up within ~10 seconds and shows it on every HUD. */
export async function setAop(areas: string[]): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.canStaff) return fail('You do not have permission to change the AOP.');

  const valid = (Array.isArray(areas) ? areas : []).filter((a) => (AOP_AREAS as readonly string[]).includes(a));
  if (!valid.length) return fail('Pick at least one area.');

  const aop = formatAop(valid);
  const stamp = await saveAop(aop, user.name);
  if (!stamp) return fail('Could not save the AOP. Try again.');

  revalidatePath('/staff');
  return { ok: true, message: `AOP set to ${aop}. It shows in game within a few seconds.` };
}


/** Server-wide clean-up from the staff panel: mass DV, delete all NPCs, delete NPC cars. Gold Command / management only. */
export async function runWorldAction(kind: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.canStaff) return fail('You do not have access to the staff panel.');
  if (!user.canModerate) return fail('Only Gold Command and management can run server-wide clean-ups.');
  if (!(kind in WORLD_ACTION_LABELS)) return fail('Unknown clean-up.');

  const q = await queueWorldAction({ action: kind as WorldActionKind, requestedBy: user.name });
  if (!q.ok) return fail('Could not queue that. Run supabase/world-actions.sql in Supabase first.');
  revalidatePath('/staff');
  return { ok: true, message: `${WORLD_ACTION_LABELS[kind as WorldActionKind]} sent to the server. It runs within a few seconds.` };
}
