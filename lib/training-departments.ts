// Trainer panel sections (MET / LAS / LFB), who can see each one, and the "do not disturb" voice-channel naming.
// Kept free of imports from lib/portal.ts and lib/departments.ts on purpose (they import this file's neighbours).
import { BRONZE_ROLE_ID, GOLD_ROLE_ID, LAS_GOLD_ROLE_ID, SILVER_ROLE_ID, TRAINER_ROLE_ID } from '@/lib/training-config';

import { LAS_BRONZE_IDS, LAS_SENIOR_IDS } from '@/lib/las-training';

export type TrainingDepartment = 'MET' | 'LAS' | 'LFB' | 'CIV';
export const TRAINING_DEPARTMENTS: TrainingDepartment[] = ['MET', 'LAS', 'LFB', 'CIV'];

export const DEPARTMENT_LABELS: Record<TrainingDepartment, string> = {
  MET: 'Metropolitan Police',
  LAS: 'London Ambulance Service',
  LFB: 'London Fire Brigade',
  CIV: 'Civilian',
};

/** Channel every training post goes to (the one you gave: 1546539630093013103). DISCORD_TRAININGS_CHANNEL_ID overrides it. */
export const TRAINING_POST_CHANNEL_ID = process.env.DISCORD_TRAININGS_CHANNEL_ID || '1546539630093013103';

const ids = (...vals: (string | undefined)[]) => vals.filter((v): v is string => !!v);

// Roles that let someone post / manage trainings for ONE department. Set the extra ones in Vercel:
//   DISCORD_LAS_TRAINER_ROLE_ID, DISCORD_LFB_TRAINER_ROLE_ID, DISCORD_CIV_TRAINER_ROLE_ID (comma-separate several IDs if needed).
const envList = (v: string | undefined) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

const DEPT_TRAINER_ROLES: Record<TrainingDepartment, string[]> = {
  // MET: the existing trainer role + Silver / Bronze command.
  MET: ids(TRAINER_ROLE_ID, SILVER_ROLE_ID, BRONZE_ROLE_ID),
  LAS: ids(...LAS_SENIOR_IDS, ...LAS_BRONZE_IDS, LAS_GOLD_ROLE_ID, process.env.DISCORD_LAS_COMMAND_ROLE_ID, ...envList(process.env.DISCORD_LAS_TRAINER_ROLE_ID)),
  LFB: ids(process.env.DISCORD_LFB_COMMAND_ROLE_ID, ...envList(process.env.DISCORD_LFB_TRAINER_ROLE_ID)),
  // CIV: the civilian command role (same one that opens Civilian Command) + optional trainer-only roles.
  CIV: ids(process.env.DISCORD_CIV_COMMAND_ROLE_ID, ...envList(process.env.DISCORD_CIV_TRAINER_ROLE_ID)),
};

/**
 * Which sections of the trainer panel this member can see and post to.
 * Management and Met Gold Command see all three (same rule as the command suites); everyone else only
 * sees the department(s) their own roles belong to.
 */
export function trainerDepartments(roles: string[], isManagement: boolean): TrainingDepartment[] {
  if (isManagement || (!!GOLD_ROLE_ID && roles.includes(GOLD_ROLE_ID))) return [...TRAINING_DEPARTMENTS];
  return TRAINING_DEPARTMENTS.filter((d) => DEPT_TRAINER_ROLES[d].some((r) => roles.includes(r)));
}

/** Roles that make someone a trainer for LAS / LFB (used for portal access checks). */
export const isDeptTrainerRoles = (roles: string[]) =>
  TRAINING_DEPARTMENTS.some((d) => DEPT_TRAINER_ROLES[d].some((r) => roles.includes(r)));

export const asDepartment = (v: unknown): TrainingDepartment =>
  TRAINING_DEPARTMENTS.includes(v as TrainingDepartment) ? (v as TrainingDepartment) : 'MET';

// ---- Training room voice channel name: "🚨 DND CED Training 🚨" ----

/** "CED Training" / "CED Course" -> "CED". */
export function defaultVcLabel(title: string): string {
  return title.replace(/\s*\b(training|course|qualification)\s*$/i, '').trim() || title.trim();
}

export function trainingVcName(label: string): string {
  const clean = label.replace(/[^\p{L}\p{N}\s&/+().-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return `🚨 DND ${clean || 'Training'} Training 🚨`;
}
