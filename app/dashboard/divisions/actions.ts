'use server';

import { revalidatePath } from 'next/cache';
import { getPortalUser, supabaseAdmin } from '@/lib/portal';
import { addGuildRole, applicationsLogChannel, logEmbed } from '@/lib/discord';
import { GOLD_MANAGED_DEPARTMENTS, canManageCivDepartment, canManageLasDepartment } from '@/lib/departments';
import { GOLD_ROLE_ID } from '@/lib/training-config';
import { syncDivisionsEmbed } from '@/lib/divisions-sync';
import { closeExpiredDivisions } from '@/lib/division-deadlines';
import { londonToday } from '@/lib/london-time';
import type { ActionResult, Division } from '@/lib/portal-types';

const fail = (message: string): ActionResult => ({ ok: false, message });
/** Management can manage every division. Gold Command can manage the LAS / LFB / Control recruitment divisions. */
function canManage(user: NonNullable<Awaited<ReturnType<typeof getPortalUser>>>, department: string | null | undefined) {
  if (user.isManagement) return true;
  if (canManageLasDepartment(user.roles, department)) return true; // LAS Gold Command + developers: LAS / Control only
  if (canManageCivDepartment(user.roles, department)) return true; // Civilian command role: CIV only
  return !!department && GOLD_MANAGED_DEPARTMENTS.includes(department) && !!GOLD_ROLE_ID && user.roles.includes(GOLD_ROLE_ID);
}

const field = (fd: FormData, key: string, max: number) => String(fd.get(key) ?? '').trim().slice(0, max);

export async function setDivisionStatus(divisionId: string, status: 'open' | 'closed'): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user) return fail('Please log in again.');
  if (status !== 'open' && status !== 'closed') return fail('Invalid status.');
  const { data: target } = await supabaseAdmin.from('divisions').select('*').eq('id', divisionId).maybeSingle();
  if (!canManage(user, target?.department)) return fail('You do not have permission to change division status.');

  // Re-opening with a deadline that has already passed would just close it again, so drop the old date.
  const staleDeadline = status === 'open' && !!target?.closes_on && target.closes_on < londonToday();
  const { data, error } = await supabaseAdmin
    .from('divisions')
    .update({ status, ...(staleDeadline ? { closes_on: null } : {}), updated_by: user.name, updated_at: new Date().toISOString() })
    .eq('id', divisionId)
    .select('name')
    .maybeSingle();

  if (error || !data) return fail('Could not update that division.');

  const synced = await syncDivisionsEmbed();

  revalidatePath('/dashboard/divisions');
  revalidatePath('/dashboard/command', 'layout');
  return {
    ok: true,
    message: `${data.name} is now ${status.toUpperCase()}.${synced ? '' : ' Discord embed could not be updated (check the bot token and channel permissions).'}`,
  };
}

/** Command / management: set the Google Form link that opens when someone clicks the division name. */
export async function setDivisionLink(divisionId: string, url: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user) return fail('Please log in again.');
  const { data: linkTarget } = await supabaseAdmin.from('divisions').select('department').eq('id', divisionId).maybeSingle();
  if (!user.isCommand && !user.isManagement && !canManageLasDepartment(user.roles, linkTarget?.department) && !canManageCivDepartment(user.roles, linkTarget?.department)) {
    return fail('You do not have permission to edit application links.');
  }

  const link = String(url ?? '').trim().slice(0, 500);
  if (link && !/^https:\/\//i.test(link)) return fail('The link must start with https://');

  const { data, error } = await supabaseAdmin
    .from('divisions')
    .update({ application_url: link || null, updated_by: user.name, updated_at: new Date().toISOString() })
    .eq('id', divisionId)
    .select('name')
    .maybeSingle();

  if (error || !data) {
    console.error('Division link update failed:', error);
    return fail('Could not save the link. Have you run the latest supabase/full-setup.sql?');
  }

  const synced = await syncDivisionsEmbed();
  revalidatePath('/dashboard/divisions');
  return {
    ok: true,
    message: `${data.name}: ${link ? 'application link saved.' : 'application link removed.'}${synced ? '' : ' (Discord embed could not be updated.)'}`,
  };
}

/** Sets (or clears, with an empty string) the day a division closes itself. It closes once that day (UK time) is over. */
export async function setDivisionDeadline(divisionId: string, date: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user) return fail('Please log in again.');

  const day = String(date ?? '').trim();
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return fail('Pick a valid date.');
  if (day && day < londonToday()) return fail('That date has already passed.');

  const { data: target } = await supabaseAdmin.from('divisions').select('department').eq('id', divisionId).maybeSingle();
  if (!canManage(user, target?.department)) return fail('You do not have permission to change this division.');

  const { data, error } = await supabaseAdmin
    .from('divisions')
    .update({ closes_on: day || null, updated_by: user.name, updated_at: new Date().toISOString() })
    .eq('id', divisionId)
    .select('name')
    .maybeSingle();
  if (error || !data) {
    console.error('Division deadline update failed:', error);
    return fail('Could not save the date. Have you run the latest supabase/full-setup.sql?');
  }

  const synced = await syncDivisionsEmbed();
  revalidatePath('/dashboard/divisions');
  revalidatePath('/dashboard/command', 'layout');
  return {
    ok: true,
    message: `${data.name}: ${day ? `will close automatically after ${day}.` : 'closing date removed.'}${synced ? '' : ' (Discord embed could not be updated.)'}`,
  };
}

export async function submitApplication(formData: FormData): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user) return fail('Please log in again.');

  const divisionId = field(formData, 'divisionId', 60);
  const reason = field(formData, 'reason', 1500);
  const experience = field(formData, 'experience', 1000);
  const availability = field(formData, 'availability', 300);

  if (reason.length < 30) return fail('Tell us a bit more about why you want to join (at least 30 characters).');

  await closeExpiredDivisions(); // make sure a division past its closing date can't take applications
  const { data: division } = await supabaseAdmin.from('divisions').select('*').eq('id', divisionId).maybeSingle();
  if (!division) return fail('Division not found.');
  if ((division as Division).status !== 'open') return fail('This division is currently closed to applications.');

  const { data: existing } = await supabaseAdmin
    .from('division_applications')
    .select('status')
    .eq('division_id', divisionId)
    .eq('discord_id', user.id)
    .in('status', ['pending', 'accepted'])
    .limit(1);

  if (existing?.length) {
    return fail(
      existing[0].status === 'accepted'
        ? 'You have already been accepted into this division.'
        : 'You already have a pending application for this division.'
    );
  }

  const { error } = await supabaseAdmin.from('division_applications').insert({
    division_id: divisionId,
    discord_id: user.id,
    applicant_name: user.name,
    reason,
    experience: experience || null,
    availability: availability || null,
  });

  if (error) {
    console.error('Application insert failed:', error);
    return fail('Could not submit your application. Please try again.');
  }

  await logEmbed('NEW DIVISION APPLICATION', `${user.name} has applied to **${(division as Division).name}**.`, [
    { name: 'Applicant', value: `${user.name} (<@${user.id}>)`, inline: true },
    { name: 'Division', value: (division as Division).name, inline: true },
    { name: 'Why they want to join', value: reason.slice(0, 1000) },
    ...(experience ? [{ name: 'Experience', value: experience.slice(0, 1000) }] : []),
    ...(availability ? [{ name: 'Availability', value: availability.slice(0, 300) }] : []),
  ], 5793266, applicationsLogChannel((division as Division).department));

  revalidatePath('/dashboard/divisions');
  return { ok: true, message: 'Application submitted. Management will review it.' };
}

export async function decideApplication(
  applicationId: string,
  decision: 'accepted' | 'rejected',
  note: string
): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user) return fail('Please log in again.');
  if (decision !== 'accepted' && decision !== 'rejected') return fail('Invalid decision.');

  const { data: app } = await supabaseAdmin
    .from('division_applications')
    .select('division_id, divisions(department)')
    .eq('id', applicationId)
    .maybeSingle();
  const dept = (app as { divisions?: { department?: string } | { department?: string }[] | null } | null)?.divisions;
  const department = Array.isArray(dept) ? dept[0]?.department : dept?.department;
  if (!canManage(user, department)) return fail('You do not have permission to review applications.');

  const { data, error } = await supabaseAdmin
    .from('division_applications')
    .update({
      status: decision,
      reviewed_by: user.name,
      review_note: note.trim().slice(0, 500) || null,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', applicationId)
    .eq('status', 'pending')
    .select('*, divisions(name, discord_role_id, department)')
    .maybeSingle();

  if (error || !data) return fail('That application was already reviewed or no longer exists.');

  // Accepted into a division that has a Discord role set -> give them the role.
  let roleNote = '';
  const roleId = (data.divisions as { discord_role_id?: string | null } | null)?.discord_role_id;
  if (decision === 'accepted' && roleId) {
    const given = await addGuildRole(data.discord_id, roleId);
    roleNote = given
      ? ' Discord role given.'
      : ' (Could not give the Discord role - check the bot has Manage Roles and its role is above it.)';
  }

  await logEmbed(
    `APPLICATION ${decision.toUpperCase()}`,
    `${data.applicant_name}'s application to **${data.divisions?.name ?? data.division_id}** was ${decision}.`,
    [
      { name: 'Applicant', value: `<@${data.discord_id}>`, inline: true },
      { name: 'Reviewed By', value: user.name, inline: true },
      ...(data.review_note ? [{ name: 'Note', value: data.review_note }] : []),
    ],
    decision === 'accepted' ? 5763719 : 15548997,
    applicationsLogChannel((data.divisions as { department?: string | null } | null)?.department ?? department)
  );

  revalidatePath('/dashboard/divisions');
  revalidatePath('/dashboard/command', 'layout');
  return { ok: true, message: `Application ${decision}.${roleNote}` };
}

// Departments whose recruitment can be added to / removed from the command panel by hand.
const EDITABLE_DEPARTMENTS = ['CIV', 'LAS', 'CONTROL'];

/** Command: add a new application (e.g. "Trained Civilian") to a department's command panel. */
export async function addDivision(formData: FormData): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user) return fail('Please log in again.');

  const department = field(formData, 'department', 20).toUpperCase();
  if (!EDITABLE_DEPARTMENTS.includes(department)) return fail('Applications can only be added to the LAS, Control or Civilian panels.');
  if (!canManage(user, department)) return fail('You do not have permission to add applications here.');

  const name = field(formData, 'name', 80);
  const link = field(formData, 'link', 500);
  const description = field(formData, 'description', 300);
  const closesOn = field(formData, 'closesOn', 10);
  const roleId = field(formData, 'roleId', 25).replace(/[<@&>]/g, '');
  const openNow = formData.get('openNow') === 'on';

  if (!name) return fail('Give the application a name.');
  if (link && !/^https:\/\//i.test(link)) return fail('The link must start with https://');
  if (closesOn && !/^\d{4}-\d{2}-\d{2}$/.test(closesOn)) return fail('Pick a valid closing date.');
  if (closesOn && closesOn < londonToday()) return fail('That closing date has already passed.');
  if (roleId && !/^\d{17,20}$/.test(roleId)) return fail('The Discord role ID must be a number (right click the role > Copy Role ID).');

  const { data: existing } = await supabaseAdmin.from('divisions').select('name, sort_order').eq('department', department);
  if ((existing ?? []).some((d) => String(d.name).toLowerCase() === name.toLowerCase())) return fail('There is already an application with that name.');
  const sortOrder = Math.max(0, ...(existing ?? []).map((d) => Number(d.sort_order) || 0)) + 1;

  const { error } = await supabaseAdmin.from('divisions').insert({
    id: crypto.randomUUID(),
    name,
    department,
    description: description || null,
    sort_order: sortOrder,
    status: openNow ? 'open' : 'closed',
    application_url: link || null,
    closes_on: closesOn || null,
    discord_role_id: roleId || null,
    updated_by: user.name,
    updated_at: new Date().toISOString(),
  });
  if (error) {
    console.error('Division insert failed:', error);
    return fail(`Could not add the application: ${error.message}`);
  }

  const synced = await syncDivisionsEmbed();
  revalidatePath('/dashboard/divisions');
  revalidatePath('/dashboard/command', 'layout');
  return { ok: true, message: `${name} added and ${openNow ? 'OPEN' : 'closed'}.${synced ? '' : ' Discord embed could not be updated (check the bot token and channel permissions).'}` };
}

/** Command: remove an application that was added by mistake. Refused once it has received applications - close it instead. */
export async function removeDivision(divisionId: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user) return fail('Please log in again.');
  const { data: target } = await supabaseAdmin.from('divisions').select('name, department').eq('id', divisionId).maybeSingle();
  if (!target || !EDITABLE_DEPARTMENTS.includes(target.department)) return fail('That application cannot be removed.');
  if (!canManage(user, target.department)) return fail('You do not have permission to remove applications here.');

  const { count } = await supabaseAdmin.from('division_applications').select('id', { count: 'exact', head: true }).eq('division_id', divisionId);
  if (count && count > 0) return fail(`${target.name} has ${count} application${count === 1 ? '' : 's'} on file, so it can't be removed. Close it instead.`);

  const { error } = await supabaseAdmin.from('divisions').delete().eq('id', divisionId);
  if (error) return fail('Could not remove that application.');

  const synced = await syncDivisionsEmbed();
  revalidatePath('/dashboard/divisions');
  revalidatePath('/dashboard/command', 'layout');
  return { ok: true, message: `${target.name} removed.${synced ? '' : ' (Discord embed could not be updated.)'}` };
}
