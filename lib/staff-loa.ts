// Every staff LOA request is posted to this channel (as the log), and also to the picked division's own channel.
export const STAFF_LOA_CHANNEL_ID = '1564285919564136711';

// Put in front of a member's name while their LOA is approved.
export const STAFF_LOA_NICKNAME_PREFIX = '[LOA] ';

// Which division's command the staff member is on leave from.
export interface StaffLoaDivision {
  key: 'met' | 'las' | 'lfb' | 'civ';
  label: string;
  /** The division's own LOA channel. Empty = staff LOA channel only. */
  channelId: string;
  /** Gold + Silver command roles. They are pinged on a new request and are the only ones who can Accept / Decline it. */
  approverRoleIds: string[];
}

export const STAFF_LOA_DIVISIONS: StaffLoaDivision[] = [
  {
    key: 'met',
    label: 'Met Command',
    channelId: '1571528481739636927',
    approverRoleIds: [
      '1532828658979569894', // Met Gold Command
      '1532828760410427432', // Met Silver Command
    ],
  },
  {
    key: 'las',
    label: 'LAS Command',
    channelId: '1583965918931984414',
    approverRoleIds: [
      '1545762280199688252', // LAS Gold Command
      '1545762340782473286', // LAS Silver Command
    ],
  },
  { key: 'lfb', label: 'LFB Command', channelId: process.env.DISCORD_LFB_COMMAND_LOA_CHANNEL_ID || '', approverRoleIds: [] },
  { key: 'civ', label: 'CIV Command', channelId: process.env.DISCORD_CIV_COMMAND_LOA_CHANNEL_ID || '', approverRoleIds: [] },
];

export const STAFF_LOA_MAX_DAYS = 60; // longest single request
export const STAFF_LOA_MAX_ADVANCE_DAYS = 90; // how far ahead it can start

// ---- Auto sign-off ---------------------------------------------------------
// Personal-life reasons (school, work, holiday, family, health...) are approved straight away, no command needed.
const PERSONAL_REASON =
  /\b(school|college|uni|university|exams?|revision|gcses?|a[- ]?levels?|coursework|homework|studying|work|job|shifts?|interview|holidays?|vacation|trip|abroad|travel(l?ing)?|family|relatives?|birthday|wedding|funeral|bereavement|baby|personal|irl|real life|spending time|friends|girlfriend|boyfriend|partner|ill|sick|illness|hospital|surgery|appointment|medical|health)\b/i;

// Anything about the staff team itself is never auto-approved, even if it also mentions a personal word.
const NEEDS_A_HUMAN =
  /\b(demot\w*|disciplin\w*|complain\w*|dispute|warning|punish\w*|appeal\w*|resign\w*|quit\w*|step(ping)? down|leav(e|ing) the (team|server|staff))\b/i;

/** Longest request that can be auto-approved. Raise or lower to taste. */
export const STAFF_LOA_AUTO_APPROVE_MAX_DAYS = STAFF_LOA_MAX_DAYS;

export function isPersonalReason(reason: string, lengthDays: number): boolean {
  if (lengthDays > STAFF_LOA_AUTO_APPROVE_MAX_DAYS) return false;
  if (NEEDS_A_HUMAN.test(reason)) return false;
  return PERSONAL_REASON.test(reason);
}

export const roleMentions = (ids: string[]) => ids.map((id) => `<@&${id}>`).join(' ');
