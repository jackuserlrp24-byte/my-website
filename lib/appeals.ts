import { supabaseAdmin, MANAGEMENT_ROLE_IDS } from '@/lib/portal';
import { APPEAL_LOG_CHANNEL_ID, createPrivateChannel, getGuildBan, postMessage, sendDm, sendUnbanNotice, timeoutMember, unbanMember } from '@/lib/discord';
import { queueGameAction } from '@/lib/game-actions';
import { GOLD_ROLE_ID, STAFF_ROLE_ID } from '@/lib/training-config';
import { appealSignature } from '@/lib/appeal-signature';
import { detectionsEmbed, getDetections } from '@/lib/anticheat';

export const APPEAL_COOLDOWN_HOURS = 24; // after a (non-final) denial

export interface BanAppeal {
  id: string;
  discord_id: string;
  username: string | null;
  rp_name: string | null;
  ban_reason: string | null;
  appeal_reason: string;
  extra: string | null;
  status: 'pending' | 'accepted' | 'denied';
  reviewed_by: string | null;
  review_note: string | null;
  channel_id: string | null;
  message_id: string | null;
  appeal_type?: 'ban' | 'timeout' | null; // null / missing = ban
  invite_url?: string | null; // single-use rejoin link created when the appeal is accepted
  final_decision?: boolean | null; // denied for good - no further appeals
  created_at: string;
  reviewed_at: string | null;
}

interface ModLog {
  action_type: string;
  reason: string | null;
  moderator_name: string | null;
  created_at: string;
}

// Staff who can see the ticket channel: management + Gold command (+ any extra roles from env, comma separated).
const extraStaff = (process.env.DISCORD_APPEAL_STAFF_ROLE_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
export const APPEAL_STAFF_ROLE_IDS = [...MANAGEMENT_ROLE_IDS, GOLD_ROLE_ID, STAFF_ROLE_ID, ...extraStaff].filter(Boolean);
const APPEAL_CATEGORY_ID = process.env.DISCORD_APPEAL_CATEGORY_ID || undefined;

const unix = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);
const clip = (v: string | null | undefined, n: number) => {
  const t = (v ?? '').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const snowflakeDate = (id: string) => Math.floor((Math.floor(Number(id) / 4194304) + 1420070400000) / 1000);

const ACTION_COLOURS: Record<string, number> = { WARN: 16705372, KICK: 15105570, BAN: 15548997, UNBAN: 5763719, NOTE: 9807270 };

export async function getHistory(discordId: string): Promise<ModLog[]> {
  const { data } = await supabaseAdmin
    .from('moderation_logs')
    .select('action_type, reason, moderator_name, created_at')
    .eq('discord_id', discordId)
    .order('created_at', { ascending: false })
    .limit(200);
  return (data ?? []) as ModLog[];
}

function historyDescription(history: ModLog[]): string {
  if (!history.length) return 'No moderation history on record.';
  let out = '';
  let shown = 0;
  for (const h of history) {
    const line = `**${h.action_type}** · <t:${unix(h.created_at)}:d> · ${clip(h.moderator_name, 40) || 'Unknown'}\n> ${clip(h.reason, 180) || 'No reason'}\n`;
    if (out.length + line.length > 3700) break;
    out += line;
    shown++;
  }
  return shown < history.length ? `${out}…and ${history.length - shown} older entries.` : out.trimEnd();
}

/** Opens the private ticket channel and posts the appeal + player history + Accept / Deny buttons. */
export async function createAppealTicket(
  appeal: BanAppeal
): Promise<{ ok: true; channelId: string; messageId: string } | { ok: false; error: string }> {
  const [history, ban, whitelistRes, previous, detections] = await Promise.all([
    getHistory(appeal.discord_id),
    getGuildBan(appeal.discord_id),
    supabaseAdmin.from('user_whitelists').select('rp_name, collar_number, forename, surname').eq('discord_id', appeal.discord_id).maybeSingle(),
    supabaseAdmin.from('ban_appeals').select('status').eq('discord_id', appeal.discord_id).neq('id', appeal.id),
    getDetections(appeal.discord_id),
  ]);

  const isTimeout = appeal.appeal_type === 'timeout';
  const label = isTimeout ? 'Staff action (timeout) appeal' : 'Ban appeal';
  const count = (t: string) => history.filter((h) => h.action_type === t).length;
  const lastBan = history.find((h) => h.action_type === 'BAN');
  const lastUnbanAfter = lastBan ? history.find((h) => h.action_type === 'UNBAN' && unix(h.created_at) > unix(lastBan.created_at)) : null;
  const w = whitelistRes.data as { rp_name?: string; collar_number?: number | string; forename?: string; surname?: string } | null;
  const prev = (previous.data ?? []) as { status: string }[];

  const shortName = (appeal.username || appeal.discord_id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'player';
  const channel = await createPrivateChannel({
    name: `${isTimeout ? 'timeout-appeal' : 'appeal'}-${shortName}`,
    topic: `${label} from ${appeal.username ?? appeal.discord_id} (${appeal.discord_id})`,
    parentId: APPEAL_CATEGORY_ID,
    staffRoleIds: APPEAL_STAFF_ROLE_IDS,
  });
  if (!channel.ok) return { ok: false, error: channel.error };

  const lastTimeout = history.find((h) => h.action_type === 'TIMEOUT');
  const banLine = isTimeout
    ? lastTimeout
      ? `**Latest timeout:** <t:${unix(lastTimeout.created_at)}:f> by ${clip(lastTimeout.moderator_name, 40) || 'Unknown'}\n> ${clip(lastTimeout.reason, 300) || 'No reason'}`
      : '**Latest timeout:** none on record'
    : [
    ban ? `**Discord ban:** Yes${ban.reason ? ` - ${clip(ban.reason, 200)}` : ''}` : '**Discord ban:** No active Discord ban found',
    lastBan && !lastUnbanAfter
      ? `**Portal/in-game ban:** <t:${unix(lastBan.created_at)}:f> by ${clip(lastBan.moderator_name, 40) || 'Unknown'}\n> ${clip(lastBan.reason, 300) || 'No reason'}`
      : '**Portal/in-game ban:** none on record (or already lifted)',
  ].join('\n');

  const embeds = [
    {
      title: isTimeout ? 'STAFF ACTION APPEAL (TIMEOUT)' : 'BAN APPEAL',
      color: 5793266,
      description: `<@${appeal.discord_id}> (${appeal.username ?? 'Unknown'}) has submitted a ${isTimeout ? 'staff action (timeout)' : 'ban'} appeal.`,
      fields: [
        { name: 'Discord ID', value: `\`${appeal.discord_id}\``, inline: true },
        { name: 'Account created', value: `<t:${snowflakeDate(appeal.discord_id)}:D>`, inline: true },
        { name: 'RP / Portal name', value: clip(appeal.rp_name || w?.rp_name || (w ? `${w.forename ?? ''} ${w.surname ?? ''}` : '') || 'Not provided', 80), inline: true },
        ...(w?.collar_number ? [{ name: 'Collar', value: `[${w.collar_number}]`, inline: true }] : []),
        { name: 'Previous appeals', value: prev.length ? `${prev.length} (${prev.filter((p) => p.status === 'denied').length} denied)` : 'None', inline: true },
        { name: isTimeout ? 'Timeout status' : 'Ban status', value: banLine.slice(0, 1024) },
        { name: isTimeout ? 'Why they say they were timed out' : 'Why they say they were banned', value: clip(appeal.ban_reason, 1000) || 'Not provided' },
        { name: isTimeout ? 'Why the timeout should be removed' : 'Why they should be unbanned', value: clip(appeal.appeal_reason, 1000) },
        ...(appeal.extra ? [{ name: 'Extra / evidence', value: clip(appeal.extra, 1000) }] : []),
      ],
      timestamp: appeal.created_at,
    },
    {
      title: `PLAYER HISTORY - ${count('WARN')} warns · ${count('KICK')} kicks · ${count('BAN')} bans · ${count('UNBAN')} unbans · ${count('NOTE')} notes`,
      color: 15548997,
      description: historyDescription(history),
    },
    ...(detectionsEmbed(detections) ? [detectionsEmbed(detections)!] : []),
  ];

  const messageId = await postMessage(channel.id, {
    content: `A new ${isTimeout ? 'staff action appeal' : 'ban appeal'} needs a decision.`,
    embeds,
    components: [
      {
        type: 1,
        components: [
          { type: 2, style: 3, label: isTimeout ? 'Accept & Remove timeout' : 'Accept & Unban', custom_id: `appeal_accept:${appeal.id}` },
          { type: 2, style: 4, label: 'Deny', custom_id: `appeal_deny:${appeal.id}` },
        ],
      },
    ],
    allowed_mentions: { parse: [] },
  });
  if (!messageId) return { ok: false, error: 'The ticket channel was created but the bot could not post in it.' };

  return { ok: true, channelId: channel.id, messageId };
}

export type ReviewAppealResult =
  | { ok: true; appeal: BanAppeal; summary: string }
  | { ok: false; message: string };

/** Accept (unban everywhere) or deny an appeal. Caller must already have checked the reviewer is Gold / management. */
export async function reviewAppeal(id: string, accept: boolean, reviewer: string, note: string, final = false): Promise<ReviewAppealResult> {
  const { data } = await supabaseAdmin.from('ban_appeals').select('*').eq('id', id).maybeSingle();
  if (!data) return { ok: false, message: 'Appeal not found.' };
  const appeal = data as BanAppeal;
  if (appeal.status !== 'pending') return { ok: false, message: `This appeal was already ${appeal.status}.` };

  const cleanNote = clip(note, 800);
  const notes: string[] = [];
  const isTimeout = appeal.appeal_type === 'timeout';

  if (accept && isTimeout) {
    const t = await timeoutMember(appeal.discord_id, 0, `Timeout appeal accepted by ${reviewer}`);
    notes.push(t.ok ? 'Timeout removed.' : `Could not remove the timeout (${t.status || 'no response'}) - check the bot has Moderate Members, or they may have left the server.`);
  } else if (accept) {
    // 1) Discord ban (404 just means they were not banned on Discord)
    const d = await unbanMember(appeal.discord_id, `Ban appeal accepted by ${reviewer}`);
    if (d.ok) notes.push('Unbanned on Discord.');
    else if (d.status === 404) notes.push('No Discord ban to lift.');
    else notes.push(`Could not unban on Discord (${d.status || 'no response'}) - check the bot has Ban Members.`);

    // 2) In-game ban list
    const q = await queueGameAction({
      action: 'unban',
      targetDiscordId: appeal.discord_id,
      targetName: appeal.username,
      reason: `Ban appeal accepted by ${reviewer}`,
      requestedBy: reviewer,
    });
    notes.push(q.ok ? 'Unban sent to the game server.' : 'Could not queue the in-game unban (run the latest full-setup.sql).');
  }

  // Claim it (only if still pending) so a double-click can never run twice.
  const { data: claimed } = await supabaseAdmin
    .from('ban_appeals')
    .update({ status: accept ? 'accepted' : 'denied', reviewed_by: reviewer, review_note: cleanNote || null, reviewed_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'pending')
    .select('*')
    .maybeSingle();
  if (!claimed) return { ok: false, message: 'Someone else already decided this appeal.' };
  const isFinal = !accept && final;
  if (isFinal) {
    // Stored separately so a missing column (older database) can never block the decision itself.
    const { error: finalErr } = await supabaseAdmin.from('ban_appeals').update({ final_decision: true }).eq('id', id);
    if (finalErr) console.error('Could not save final_decision (run supabase/anticheat-setup.sql):', finalErr.message);
  }
  const deniedSig = isFinal
    ? appealSignature('denied_final')
    : appealSignature('denied_cooldown', { cooldownUnix: Math.floor(Date.now() / 1000) + APPEAL_COOLDOWN_HOURS * 3600 });

  // History entry
  await supabaseAdmin.from('moderation_logs').insert({
    discord_id: appeal.discord_id,
    username: appeal.username ?? 'Unknown',
    action_type: accept ? (isTimeout ? 'UNTIMEOUT' : 'UNBAN') : 'NOTE',
    reason: `${isTimeout ? 'Timeout' : 'Ban'} appeal ${accept ? 'accepted' : 'denied'}${cleanNote ? `: ${cleanNote}` : ''}`,
    moderator_name: reviewer,
  });

  // Tell the player (DMs may be closed, especially if they are banned from the server - the appeal page shows the result + invite too)
  let dmSent = false;
  let inviteUrl: string | null = null;
  if (accept && isTimeout) {
    dmSent = await sendDm(appeal.discord_id, {
      embeds: [
        {
          title: 'Your timeout appeal was accepted',
          description: `Your timeout has been removed.\n\n${appealSignature('approved')}`,
          color: 5763719,
          fields: cleanNote ? [{ name: 'Staff note', value: cleanNote }] : [],
          footer: { text: 'Central Operations' },
          timestamp: new Date().toISOString(),
        },
      ],
    });
  } else if (accept) {
    // Accepted: DM with a brand-new single-use invite so they can rejoin.
    const res = await sendUnbanNotice(appeal.discord_id, {
      title: 'Your ban appeal was accepted',
      description: `Your ban has been lifted. Once you are in the server, log in to the portal again.\n\n${appealSignature('approved')}`,
      note: cleanNote,
    });
    dmSent = res.dmSent;
    inviteUrl = res.inviteUrl;
    if (inviteUrl) {
      // Stored separately so a missing column (older database) can never block the decision itself.
      const { error: inviteErr } = await supabaseAdmin.from('ban_appeals').update({ invite_url: inviteUrl }).eq('id', id);
      if (inviteErr) console.error('Could not save invite_url (run the latest full-setup.sql):', inviteErr.message);
      notes.push('New rejoin invite created.');
    } else {
      notes.push('No new invite was created (player is already in the server, or the bot lacks Create Invite - set DISCORD_INVITE_URL as a fallback).');
    }
  } else {
    dmSent = await sendDm(appeal.discord_id, {
      embeds: [
        {
          title: `Your ${isTimeout ? 'timeout' : 'ban'} appeal was denied`,
          description: `Staff have reviewed your appeal and decided to keep the ${isTimeout ? 'timeout' : 'ban'} in place.\n\n${deniedSig}`,
          color: 15548997,
          fields: cleanNote ? [{ name: 'Staff note', value: cleanNote }] : [],
          footer: { text: 'Central Operations' },
          timestamp: new Date().toISOString(),
        },
      ],
    });
  }
  notes.push(dmSent ? 'Player notified by DM.' : 'Could not DM the player (they can see the result on the appeal page).');

  await postMessage(APPEAL_LOG_CHANNEL_ID, {
    embeds: [
      {
        title: `${isTimeout ? 'TIMEOUT' : 'BAN'} APPEAL ${accept ? 'ACCEPTED' : 'DENIED'}`,
        color: ACTION_COLOURS[accept ? 'UNBAN' : 'BAN'],
        fields: [
          { name: 'Player', value: `<@${appeal.discord_id}> (${appeal.username ?? 'Unknown'})`, inline: true },
          { name: 'Decided by', value: reviewer, inline: true },
          ...(!accept && isFinal ? [{ name: 'Final', value: 'No further appeals', inline: true }] : []),
          ...(accept && !isTimeout ? [{ name: 'Rejoin invite', value: inviteUrl ? 'Created and sent' : 'Not needed / unavailable', inline: true }] : []),
          ...(cleanNote ? [{ name: 'Note', value: cleanNote }] : []),
        ],
        timestamp: new Date().toISOString(),
      },
    ],
    allowed_mentions: { parse: [] },
  });

  return { ok: true, appeal: { ...(claimed as BanAppeal), invite_url: inviteUrl }, summary: notes.join(' ') };
}

/** Logs a freshly submitted appeal in the appeal log channel. */
export async function logNewAppeal(appeal: BanAppeal) {
  await postMessage(APPEAL_LOG_CHANNEL_ID, {
    embeds: [
      {
        title: appeal.appeal_type === 'timeout' ? 'NEW TIMEOUT APPEAL' : 'NEW BAN APPEAL',
        color: 5793266,
        fields: [
          { name: 'Player', value: `<@${appeal.discord_id}> (${appeal.username ?? 'Unknown'})`, inline: true },
          { name: 'Ticket', value: appeal.channel_id ? `<#${appeal.channel_id}>` : 'Opening...', inline: true },
          { name: appeal.appeal_type === 'timeout' ? 'Why the timeout should be removed' : 'Why they should be unbanned', value: clip(appeal.appeal_reason, 900) },
        ],
        timestamp: new Date().toISOString(),
      },
    ],
    allowed_mentions: { parse: [] },
  });
}

// ---- Messages between staff and the player (sent from the portal) ----

export interface AppealMessage {
  id: string;
  appeal_id: string;
  sender_name: string;
  sender_role: string | null;
  body: string;
  dm_sent: boolean | null;
  created_at: string;
}

export async function listAppealMessages(appealId: string): Promise<AppealMessage[]> {
  const { data } = await supabaseAdmin.from('ban_appeal_messages').select('*').eq('appeal_id', appealId).order('created_at', { ascending: true }).limit(100);
  return (data ?? []) as AppealMessage[];
}

/** Staff message: saved, DMed to the player (with the standard signature) and mirrored in the Discord ticket. */
export async function sendAppealMessage(
  appealId: string,
  sender: { name: string; role: string },
  text: string
): Promise<{ ok: true; dmSent: boolean } | { ok: false; message: string }> {
  const body = clip(text, 1500);
  if (body.length < 2) return { ok: false, message: 'Write a message first.' };

  const { data } = await supabaseAdmin.from('ban_appeals').select('*').eq('id', appealId).maybeSingle();
  if (!data) return { ok: false, message: 'Appeal not found.' };
  const appeal = data as BanAppeal;

  const signature = appealSignature('standard');
  const dmSent = await sendDm(appeal.discord_id, {
    embeds: [
      {
        title: `Message about your ${appeal.appeal_type === 'timeout' ? 'timeout' : 'ban'} appeal`,
        description: `${body}\n\n${signature}`,
        color: 5793266,
        author: { name: `${sender.name} · ${sender.role}` },
        timestamp: new Date().toISOString(),
      },
    ],
  });

  const { error } = await supabaseAdmin.from('ban_appeal_messages').insert({
    appeal_id: appealId,
    sender_name: sender.name,
    sender_role: sender.role,
    body,
    dm_sent: dmSent,
  });
  if (error) {
    console.error('ban_appeal_messages insert failed (run supabase/anticheat-setup.sql):', error.message);
    return { ok: false, message: 'Could not save the message. Have you run supabase/anticheat-setup.sql?' };
  }

  if (appeal.channel_id) {
    await postMessage(appeal.channel_id, {
      embeds: [
        {
          description: `${body}\n\n${signature}`,
          color: 5793266,
          author: { name: `${sender.name} · ${sender.role}` },
          footer: { text: dmSent ? 'Sent to the player by DM' : 'DM failed - the player can read it on the appeal page' },
          timestamp: new Date().toISOString(),
        },
      ],
      allowed_mentions: { parse: [] },
    });
  }
  return { ok: true, dmSent };
}
