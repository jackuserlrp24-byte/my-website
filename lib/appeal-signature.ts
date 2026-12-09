import { MANAGEMENT_ROLE_IDS, DEVELOPER_ROLE_IDS } from '@/lib/portal';
import { BRONZE_ROLE_ID, GOLD_ROLE_ID, SILVER_ROLE_ID, STAFF_ROLE_ID, hasRoleId } from '@/lib/training-config';

export const SIGN_TEAM = 'Central Operations Staff Team';

export type SignatureKind = 'standard' | 'denied_final' | 'denied_cooldown' | 'approved';

/** The sign-off added to every appeal message / decision (Discord markdown: `-#` is the small subtext line). */
export function appealSignature(kind: SignatureKind = 'standard', opts: { cooldownUnix?: number; cooldownText?: string } = {}): string {
  switch (kind) {
    case 'denied_final':
      return `Regards,\n**${SIGN_TEAM}**\n-# Central Operations • This decision is final. Further appeals regarding this ban will not be reviewed.`;
    case 'denied_cooldown': {
      const when = opts.cooldownUnix ? `<t:${opts.cooldownUnix}:D>` : opts.cooldownText || '30 days';
      return `Regards,\n**${SIGN_TEAM}**\n-# Central Operations • You may submit a new appeal after ${when}.`;
    }
    case 'approved':
      return `Welcome back,\n**${SIGN_TEAM}**\n-# Central Operations • Please review #rules upon rejoining. Future violations may result in a permanent ban.`;
    default:
      return `Regards,\n**${SIGN_TEAM}**\n-# Ban Appeals & Moderation • Central Operations`;
  }
}

/** Highest staff role label for a set of Discord role ids (shown next to the sender's name on ticket messages). */
export function staffRoleLabel(roles: string[]): string {
  if (DEVELOPER_ROLE_IDS.some((r) => roles.includes(r))) return 'Developer';
  if (MANAGEMENT_ROLE_IDS.some((r) => roles.includes(r))) return 'Management';
  if (hasRoleId(roles, GOLD_ROLE_ID)) return 'Gold Command';
  if (hasRoleId(roles, SILVER_ROLE_ID)) return 'Silver Command';
  if (hasRoleId(roles, BRONZE_ROLE_ID)) return 'Bronze Command';
  return 'Staff';
}
