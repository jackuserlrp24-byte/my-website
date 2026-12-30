import { cache } from 'react';
import { createClient } from '@supabase/supabase-js';
import { getDiscordSession } from '@/lib/discord-session';
import { getGuildMember } from '@/lib/discord-member';
import { isDeptTrainerRoles, trainerDepartments, type TrainingDepartment } from '@/lib/training-departments';
import { BRONZE_ROLE_ID, DEV_ROLE_ID, FULL_ACCESS_ROLE_IDS, GOLD_ROLE_ID, LAS_GOLD_ROLE_ID, OWNERSHIP_ROLE_IDS, SILVER_ROLE_ID, STAFF_ROLE_ID, hasCommandAccess, hasRoleId, isTrainerRoles } from '@/lib/training-config';

import { LAS_COMMAND_KEYS, isLasKey, isLasSenior, isLasTrainingStaff } from '@/lib/las-training';

export const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export const PORTAL_URL = 'https://www.centraloperationsportal.com';

const MASTER_ROLE_ID = '1497557905275224149';
const MANAGEMENT_ROLE_ALT = '1497557905275224148';

/** Management + Ownership: full access, and they can log in with no whitelist / RP account. */
export const MANAGEMENT_ROLE_IDS = [MASTER_ROLE_ID, MANAGEMENT_ROLE_ALT, ...OWNERSHIP_ROLE_IDS, ...FULL_ACCESS_ROLE_IDS];

/** Founder + developer roles: the only people who can open the Developer panel and who bypass maintenance mode. */
export const DEVELOPER_ROLE_IDS = Array.from(
  new Set(
    (process.env.DISCORD_DEVELOPER_ROLE_IDS || '1497557905275224151,1497557905275224148')
      .split(',')
      .map((s) => s.trim())
      .concat(DEV_ROLE_ID)
      .filter(Boolean)
  )
);

/** Roles that give normal portal access (trainings, divisions, etc). */
export const WHITELISTED_ROLES = [
  '1533037093306105896',
  '1532781088827507038',
  '1532841715151671436',
  '1534119748416049193',
  '1532781271477129226',
  '1533023231206883338',
  '1533023096922050750',
  '1532828055154720981',
  '1532781330071425104',
  '1546219971359543408'
];

/**
 * Who can SEE and USE the Staff Panel: the Staff team, Developers and Founders (and the Ownership roles).
 * Gold / Silver / Bronze command and plain Management do NOT get in unless they also hold one of these.
 * The nav link, every staff page and every staff action use this one rule, so what a person can see and
 * what they can do can never drift apart. To let another role in, add it here.
 */
export const canStaffRoles = (roles: string[]) =>
  hasRoleId(roles, STAFF_ROLE_ID) ||
  DEVELOPER_ROLE_IDS.some((r) => roles.includes(r)) || // founder + developer roles (includes DISCORD_DEVELOPER_ROLE_ID)
  OWNERSHIP_ROLE_IDS.some((r) => roles.includes(r)) ||
  FULL_ACCESS_ROLE_IDS.some((r) => roles.includes(r));

/** Silver + Gold command, LAS Gold Command (or management) approve / deny role requests. */
export const canReviewRoleRequests = (roles: string[]) =>
  hasRoleId(roles, GOLD_ROLE_ID) || hasRoleId(roles, LAS_GOLD_ROLE_ID) || hasRoleId(roles, SILVER_ROLE_ID) || MANAGEMENT_ROLE_IDS.some((r) => roles.includes(r));

const isLasApprover = (roles: string[]) => isLasSenior(roles) || hasRoleId(roles, LAS_GOLD_ROLE_ID);

/** Roles that let someone request ANY role. LAS rank holders without one of these can only request LAS roles. */
export const canRequestAnyRole = (roles: string[]) =>
  MANAGEMENT_ROLE_IDS.some((r) => roles.includes(r)) ||
  isTrainerRoles(roles) ||
  [GOLD_ROLE_ID, LAS_GOLD_ROLE_ID, SILVER_ROLE_ID, BRONZE_ROLE_ID].some((id) => hasRoleId(roles, id));

export const canRequestRole = (roles: string[], key: string) => {
  if (LAS_COMMAND_KEYS.includes(key)) return isLasTrainingStaff(roles) || isLasApprover(roles) || MANAGEMENT_ROLE_IDS.some((r) => roles.includes(r));
  return canRequestAnyRole(roles) || (isLasKey(key) && isLasTrainingStaff(roles));
};

export const canReviewRole = (roles: string[], key: string) => {
  if (MANAGEMENT_ROLE_IDS.some((r) => roles.includes(r))) return true;
  if (LAS_COMMAND_KEYS.includes(key)) return isLasApprover(roles);
  return canReviewRoleRequests(roles) || (isLasKey(key) && isLasApprover(roles));
};

/** LAS Silver / Gold (not management) need someone else to approve requests they made, or that give THEM a role. */
export const needsSecondApprover = (roles: string[], userId: string, requestedById: string, targetId: string) =>
  isLasApprover(roles) && !MANAGEMENT_ROLE_IDS.some((r) => roles.includes(r)) && (userId === requestedById || userId === targetId);

/**
 * Developer-only / staff-only accounts: people whose ONLY way into the portal is the Developer role or the Staff role.
 * Returns the single section they are allowed to see, or null for everyone else.
 */
export function limitedAccess(roles: string[]): 'developer' | 'staff' | null {
  const hasOther =
    roles.some((r) => WHITELISTED_ROLES.includes(r)) ||
    MANAGEMENT_ROLE_IDS.some((r) => roles.includes(r)) ||
    hasCommandAccess(roles) ||
    isTrainerRoles(roles) ||
    isDeptTrainerRoles(roles) ||
    hasRoleId(roles, GOLD_ROLE_ID) ||
    hasRoleId(roles, SILVER_ROLE_ID) ||
    hasRoleId(roles, BRONZE_ROLE_ID);
  if (hasOther) return null;
  if (hasRoleId(roles, DEV_ROLE_ID) || roles.some((r) => DEVELOPER_ROLE_IDS.includes(r))) return 'developer';
  if (hasRoleId(roles, STAFF_ROLE_ID)) return 'staff';
  return null;
}

/** Where a limited user must be sent instead of the general pages (dashboard home, trainings, divisions, patrols). */
export const limitedHome = (kind: 'developer' | 'staff' | null) =>
  kind === 'developer' ? '/developer' : kind === 'staff' ? '/staff' : null;

export interface PortalUser {
  id: string;
  name: string;
  isManagement: boolean;
  isDeveloper: boolean; // founder / developer - Developer panel + bypasses maintenance mode
  isCommand: boolean; // can see the Command tab and edit division application links
  isTrainer: boolean; // can open the trainer panel and post trainings (trainer role, bronze/silver/gold, management)
  trainerDepartments: TrainingDepartment[]; // trainer-panel sections this person can see / post to (MET, LAS, LFB)
  canRequestRoles: boolean; // trainer role, bronze, silver, gold, management
  canReviewRoleRequests: boolean; // silver, gold, management
  canViewApplications: boolean; // silver, gold, management
  canStaff: boolean; // staff panel + ban appeals: staff role, developer / founder, ownership
  canSwapHost: boolean; // gold command + management: change the instructor / host of a training
  canModerate: boolean; // staff panel: kick / ban / unban (gold, management)
  limited: 'developer' | 'staff' | null; // developer-only / staff-only accounts only see their own panel(s)
  roles: string[];
}

/**
 * Resolves the logged-in user from the signed session cookie and re-checks
 * their live server membership + roles with the bot. Returns null if they
 * are logged out or not in the server.
 */
async function loadPortalUser(): Promise<PortalUser | null> {
  const session = await getDiscordSession();
  const id = session?.id;
  if (!id) return null;

  try {
    const result = await getGuildMember(id);
    if (result.status !== 'ok') return null;

    const member = result.member;
    const roles: string[] = Array.isArray(member.roles) ? member.roles : [];

    const isManagement = MANAGEMENT_ROLE_IDS.some((r) => roles.includes(r));

    return {
      id,
      name: member.nick || member.user?.global_name || member.user?.username || 'Unknown',
      isManagement,
      isDeveloper: roles.some((r) => DEVELOPER_ROLE_IDS.includes(r)),
      isCommand: hasCommandAccess(roles),
      trainerDepartments: trainerDepartments(roles, isManagement),
      isTrainer:
        isManagement ||
        isTrainerRoles(roles) ||
        isDeptTrainerRoles(roles) ||
        hasRoleId(roles, GOLD_ROLE_ID) ||
        hasRoleId(roles, SILVER_ROLE_ID) ||
        hasRoleId(roles, BRONZE_ROLE_ID),
      canRequestRoles: canRequestAnyRole(roles) || isLasTrainingStaff(roles),
      canReviewRoleRequests: canReviewRoleRequests(roles) || isLasApprover(roles),
      canStaff: canStaffRoles(roles),
      canSwapHost: isManagement || hasRoleId(roles, GOLD_ROLE_ID) || hasRoleId(roles, LAS_GOLD_ROLE_ID),
      canModerate: isManagement || hasRoleId(roles, GOLD_ROLE_ID),
      canViewApplications:
        isManagement || hasRoleId(roles, GOLD_ROLE_ID) || hasRoleId(roles, SILVER_ROLE_ID),
      limited: limitedAccess(roles),
      roles,
    };
  } catch (err) {
    console.error('getPortalUser failed:', err);
    return null;
  }
}

/** Same lookup, but done once per request - the staff layout and the page under it share one Discord call. */
export const getPortalUser = cache(loadPortalUser);
