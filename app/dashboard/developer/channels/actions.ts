'use server';

import { revalidatePath } from 'next/cache';
import { supabaseAdmin } from '@/lib/portal';
import type { ActionResult } from '@/lib/portal-types';

// ---- ADAPT THESE TWO THINGS ---------------------------------------------------------------------------------
// 1) requireDeveloper(): reuse whatever your other developer-panel actions use to read the signed-in user's roles.
//    It FAILS CLOSED until you wire it up, so nobody can edit channels by accident.
// 2) Table / column names below (`channels`: id, name, discord_channel_id, description).
// --------------------------------------------------------------------------------------------------------------
async function requireDeveloper(): Promise<{ name: string }> {
  // e.g. const s = await getSession(); if (!s || !(hasRoleId(s.roles, DEV_ROLE_ID) || s.isManagement)) throw ...; return { name: s.name };
  throw new Error('requireDeveloper() is not wired to your session helper yet.');
}

const DISCORD_ID = /^\d{17,20}$/;

export async function updateChannel(id: string, fd: FormData): Promise<ActionResult> {
  let user: { name: string };
  try {
    user = await requireDeveloper();
  } catch {
    return { ok: false, message: 'You do not have permission to edit channels.' };
  }

  const name = String(fd.get('name') ?? '').trim();
  const discordId = String(fd.get('discordChannelId') ?? '').trim();
  const description = String(fd.get('description') ?? '').trim();

  if (!name || name.length > 80) return { ok: false, message: 'Name is required (80 characters max).' };
  if (!DISCORD_ID.test(discordId)) return { ok: false, message: 'Discord channel ID must be 17-20 digits.' };
  if (description.length > 300) return { ok: false, message: 'Description is too long (300 max).' };

  const { data, error } = await supabaseAdmin
    .from('channels')
    .update({ name, discord_channel_id: discordId, description: description || null, updated_at: new Date().toISOString(), updated_by: user.name })
    .eq('id', id)
    .select('id')
    .maybeSingle();

  if (error) return { ok: false, message: `Could not save: ${error.message}` };
  if (!data) return { ok: false, message: 'That channel no longer exists.' };

  revalidatePath('/dashboard/developer');
  return { ok: true, message: `Saved ${name}.` };
}
