'use server';

import { getPortalUser } from '@/lib/portal';
import { postPatrol, recentPatrols, removePatrol } from '@/lib/patrol-post';
import type { ActionResult } from '@/lib/portal-types';

/** Post a patrol from the Staff Panel > Patrols tab. Same people who can open that tab (staff, not limited accounts). */
export async function postStaffPatrol(formData: FormData): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.canStaff || user.limited) return { ok: false, message: 'You do not have permission to post patrols.' };
  return postPatrol(formData);
}

/** Delete a patrol (also removes its Discord message). Same people who can post patrols. */
export async function deleteStaffPatrol(id: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.canStaff || user.limited) return { ok: false, message: 'You do not have permission to delete patrols.' };
  if (!/^PAT-\d+$/.test(id)) return { ok: false, message: 'Invalid patrol.' };
  return removePatrol(id);
}

export async function listStaffPatrols() {
  const user = await getPortalUser();
  if (!user?.canStaff || user.limited) return [];
  return recentPatrols();
}
