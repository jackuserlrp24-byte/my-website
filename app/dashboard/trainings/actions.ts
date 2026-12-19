'use server';

import { revalidatePath } from 'next/cache';
import { getPortalUser, supabaseAdmin } from '@/lib/portal';
import { TRAININGS_CHANNEL_ID, deleteMessage, editMessage, getGuildMember, postMessage, sendDm } from '@/lib/discord';
import { trainingCancelDmPayload, trainingCompleteDmPayload, trainingDelayDmPayload, trainingDmPayload, trainingPayload } from '@/lib/embeds';
import { bookOnTraining, cantMakeTraining } from '@/lib/training-attend';
import { daysBetween, isLateNightLondon, londonLocalToUtc, londonToday, prettyDate } from '@/lib/london-time';
import { REQUESTABLE_ROLES, TRAINING_PING_ROLE_ID, TRAINING_ROOM_IDS } from '@/lib/training-config';
import { asDepartment, defaultVcLabel, TRAINING_POST_CHANNEL_ID } from '@/lib/training-departments';
import { applyTrainingRoomName, restoreTrainingRoomName, roomNameFor } from '@/lib/training-vc';
import { markTrainingComplete } from '@/lib/training-complete';
import { dmMany, hostChangeDmPayload, newHostDmPayload, rescheduleDmPayload, resetReminder, trainingAudience } from '@/lib/training-notify';
import { pickFreeRoom } from '@/lib/training-rooms';
import { liftBarsForKey } from '@/lib/training-bars';
import { trainingKey } from '@/lib/training-key';
import { TRAINING_TEMPLATES } from '@/lib/training-templates';
import type { ActionResult, Training } from '@/lib/portal-types';

const fail = (message: string): ActionResult => ({ ok: false, message });

/** True while it is curfew in London (the Post Training form uses this to lock the silent-ping tick). */
export async function getCurfewStatus(): Promise<boolean> {
  return isLateNightLondon();
}
const field = (fd: FormData, key: string, max: number) => String(fd.get(key) ?? '').trim().slice(0, max);

async function divisionName(id: string | null): Promise<string | null> {
  if (!id) return null;
  const { data } = await supabaseAdmin.from('divisions').select('name').eq('id', id).maybeSingle();
  return data?.name ?? null;
}

const MAX_REQUIRED_ROLES = 10;

/**
 * The browser sends role KEYS (e.g. "ipp"); the real Discord role IDs are looked up here so they always match the
 * server's env overrides. Returns the role IDs, or an error message string.
 */
function keysToRoleIds(keys: string[]): string[] | string {
  const picked = Array.from(new Set(keys.map((v) => String(v).trim()).filter(Boolean)));
  const roles = picked.map((k) => REQUESTABLE_ROLES.find((r) => r.key === k && r.roleId));
  if (roles.some((r) => !r)) return 'One of the selected requirement roles is not valid.';
  if (picked.length > MAX_REQUIRED_ROLES) return `Pick up to ${MAX_REQUIRED_ROLES} requirement roles.`;
  return roles.map((r) => r!.roleId);
}

const readRequiredRoles = (formData: FormData) => keysToRoleIds(formData.getAll('requiredRole').map(String));

export async function createTraining(formData: FormData): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.isTrainer) return fail('Only trainers can post trainings.');
  const department = asDepartment(formData.get('department'));
  if (!user.trainerDepartments.includes(department)) return fail(`You don't have access to post ${department} trainings.`);
  const requiredRoles = readRequiredRoles(formData);
  if (typeof requiredRoles === 'string') return fail(requiredRoles);

  const title = field(formData, 'title', 100);
  const date = field(formData, 'date', 10);
  const startTime = field(formData, 'startTime', 5);
  const divisionId = field(formData, 'divisionId', 60) || null;
  const description = field(formData, 'description', 1500);
  const imageUrl = field(formData, 'imageUrl', 500);
  const ping = formData.get('ping') === 'on';
  const ippId = REQUESTABLE_ROLES.find((r) => r.key === 'ipp')?.roleId;
  const advId = REQUESTABLE_ROLES.find((r) => r.key === 'advanced')?.roleId;
  const requiresIpp = !!ippId && !!advId && requiredRoles.includes(ippId) && requiredRoles.includes(advId); // legacy flag, kept for the calendar / old posts
  const vcLabel = field(formData, 'vcLabel', 60) || defaultVcLabel(title);

  if (!title) return fail('Give the training a title.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('Pick a valid date.');
  if (!/^\d{2}:\d{2}$/.test(startTime)) return fail('Pick a start time.');
  if (imageUrl && !/^https:\/\//i.test(imageUrl)) return fail('Image URL must start with https://');

  const startsAt = londonLocalToUtc(date, startTime);
  if (Number.isNaN(startsAt.getTime())) return fail('Invalid date or time.');
  if (daysBetween(londonToday(), date) < 0) return fail(`${prettyDate(date)} has already passed - pick today or a day in the future.`);
  if (startsAt.getTime() < Date.now()) return fail('That start time has already passed - pick a later time.');
  // No end time on the form: it's the template's length (default 60 min) so rooms and "finished" checks still work.
  const tplKey = field(formData, 'templateKey', 60);
  const durationMins = TRAINING_TEMPLATES.find((t) => t.key === tplKey)?.durationMins ?? 60;
  const endsAt = new Date(startsAt.getTime() + durationMins * 60000);

  const { data: row, error } = await supabaseAdmin
    .from('trainings')
    .insert({
      title,
      division_id: divisionId,
      host: user.name,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      description: description || null,
      image_url: imageUrl || null,
      requires_ipp: requiresIpp,
      department,
      required_role_ids: requiredRoles,
      vc_label: vcLabel,
      attending: [],
    })
    .select('*')
    .single();

  if (error || !row) {
    console.error('Training insert failed:', error);
    const detail = error ? [error.code, error.message, error.details, error.hint].filter(Boolean).join(' | ') : 'no row returned';
    const missingColumn = error?.code === 'PGRST204' || error?.code === '42703' || /schema cache|column .* does not exist|Could not find the/i.test(error?.message ?? '');
    const badValue = error?.code === '23514' || error?.code === '23503' || error?.code === '22P02';
    const hint = missingColumn
      ? ' A column is missing or Supabase has not reloaded its schema: run supabase/fix-trainings-insert.sql in the SQL editor.'
      : badValue
        ? ' The database rejected a value (e.g. the CIV department or a division): run supabase/fix-trainings-insert.sql in the SQL editor.'
        : '';
    return fail(`Could not save the training (${detail}).${hint}`);
  }

  const training = row as Training;
  // Remember which template it came from, and posting a new training of this kind ends everyone's bar for that kind.
  const templateKeyInput = field(formData, 'templateKey', 60);
  const templateKey = TRAINING_TEMPLATES.some((t) => t.key === templateKeyInput) ? templateKeyInput : null;
  if (templateKey) await supabaseAdmin.from('trainings').update({ template_key: templateKey }).eq('id', training.id);
  const liftedBars = await liftBarsForKey(trainingKey({ title: training.title, template_key: templateKey }), 'New training posted');
  // Remember who the instructor is (so the "did anyone leave?" DM reaches them). Best-effort: needs supabase/training-complete.sql.
  await supabaseAdmin.from('trainings').update({ host_id: user.id }).eq('id', training.id);
  // Assign a free training room (needs DISCORD_TRAINING_ROOM_IDS + supabase/training-rooms.sql).
  const roomId = await pickFreeRoom(training.starts_at, training.ends_at, training.id);
  if (roomId) {
    const { error: roomErr } = await supabaseAdmin.from('trainings').update({ room_id: roomId }).eq('id', training.id);
    if (!roomErr) training.room_id = roomId;
  }
  // Silent ping is forced during curfew (9pm-7am London) whatever the browser sent; outside curfew a trainer can still tick it.
  const silent = isLateNightLondon() || formData.get('silentPing') === 'on';
  const messageId = await postMessage(TRAINING_POST_CHANNEL_ID, {
    ...(ping ? { content: `<@&${TRAINING_PING_ROLE_ID}>` } : {}),
    ...trainingPayload(training, await divisionName(divisionId)),
    allowed_mentions: ping ? { roles: [TRAINING_PING_ROLE_ID] } : { parse: [] },
    ...(ping && silent ? { flags: 4096 } : {}), // SUPPRESS_NOTIFICATIONS: still tags the role, but no push / sound
  });

  // Tell the instructor which room they were given (by DM, not on the public post).
  if (training.room_id) {
    const roomNumber = TRAINING_ROOM_IDS.indexOf(training.room_id) + 1;
    await sendDm(user.id, {
      embeds: [
        {
          title: roomNumber > 0 ? `You've been assigned to Training Room ${roomNumber}` : "You've been assigned a training room",
          description: `**${training.title}** (${training.id}) will run in <#${training.room_id}>.\nThe room is renamed to **${roomNameFor(training)}** shortly before it starts.`,
          color: 5763719,
          footer: { text: 'Central Operations Portal' },
        },
      ],
      allowed_mentions: { parse: [] },
    });
  }

  if (messageId) {
    await supabaseAdmin
      .from('trainings')
      .update({ discord_message_id: messageId, discord_channel_id: TRAINING_POST_CHANNEL_ID })
      .eq('id', training.id);
  }

  revalidatePath('/dashboard/trainings');
  return {
    ok: true,
    message: messageId
      ? `${training.id} posted to the website and Discord.${training.room_id ? ' Training room assigned.' : ''}${liftedBars ? ` ${liftedBars} bar${liftedBars === 1 ? '' : 's'} for this training lifted.` : ''}`
      : `${training.id} saved, but posting to Discord failed (check the bot token and channel permissions).`,
  };
}

export async function attendTraining(trainingId: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user) return fail('Please log in again.');

  const { data } = await supabaseAdmin.from('trainings').select('*').eq('id', trainingId).maybeSingle();
  if (!data) return fail('Training not found.');

  const result = await bookOnTraining(data as Training, user.name, user.roles, user.id);
  if (result.status === 'already') return { ok: true, message: 'You are already booked on this training.' };
  if (result.status !== 'booked') return fail(result.message);

  const training = result.training;
  const divName = await divisionName(training.division_id);

  if (training.discord_message_id) {
    await editMessage(
      training.discord_channel_id || TRAININGS_CHANNEL_ID,
      training.discord_message_id,
      trainingPayload(training, divName)
    );
  }

  const dmSent = await sendDm(user.id, trainingDmPayload(training, divName));

  revalidatePath('/dashboard/trainings');
  return {
    ok: true,
    message: dmSent
      ? 'Booked on. Check your Discord DMs for the details and which VC to wait in.'
      : 'Booked on, but I could not DM you - turn on DMs from server members so you get reminders.',
  };
}

export async function cantMakeTrainingAction(trainingId: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user) return fail('Please log in again.');

  const { data } = await supabaseAdmin.from('trainings').select('*').eq('id', trainingId).maybeSingle();
  if (!data) return fail('Training not found.');

  const result = await cantMakeTraining(data as Training, user.name, user.id);
  if (result.status === 'already') return { ok: true, message: "You're already marked as unable to make this training." };
  if (result.status !== 'removed') return fail(result.message.replace(/\*\*/g, ''));

  const training = result.training;
  if (training.discord_message_id) {
    await editMessage(
      training.discord_channel_id || TRAININGS_CHANNEL_ID,
      training.discord_message_id,
      trainingPayload(training, await divisionName(training.division_id))
    );
  }

  revalidatePath('/dashboard/trainings');
  return { ok: true, message: "Marked as can't make it. You've been taken off the attending list." };
}

const MAX_DELAY_MINUTES = 240;

/** Trainers only: push a training back by N minutes, update the Discord post and DM everyone booked on. */
export async function delayTraining(trainingId: string, minutes: number, reason: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.isTrainer) return fail('Only trainers can delay trainings.');

  const mins = Math.round(Number(minutes));
  if (!Number.isFinite(mins) || mins < 1 || mins > MAX_DELAY_MINUTES) {
    return fail(`Delay must be between 1 and ${MAX_DELAY_MINUTES} minutes.`);
  }
  const note = String(reason ?? '').trim().slice(0, 200);

  const { data } = await supabaseAdmin.from('trainings').select('*').eq('id', trainingId).maybeSingle();
  if (!data) return fail('Training not found.');
  const current = data as Training;
  if (new Date(current.ends_at) < new Date()) return fail('This training has already finished.');

  const shift = mins * 60 * 1000;
  const { data: row, error } = await supabaseAdmin
    .from('trainings')
    .update({
      starts_at: new Date(new Date(current.starts_at).getTime() + shift).toISOString(),
      ends_at: new Date(new Date(current.ends_at).getTime() + shift).toISOString(),
      delayed_minutes: (current.delayed_minutes ?? 0) + mins,
      delay_reason: note || current.delay_reason,
      original_starts_at: current.original_starts_at ?? current.starts_at,
    })
    .eq('id', trainingId)
    .select('*')
    .single();

  if (error || !row) {
    console.error('Training delay failed:', error);
    return fail('Could not delay the training. Have you run the latest supabase/full-setup.sql?');
  }

  const training = row as Training;
  const divName = await divisionName(training.division_id);

  // The Discord post is edited in place (no extra channel message, no ping); everyone involved gets a DM instead.
  if (training.discord_message_id) {
    await editMessage(training.discord_channel_id || TRAININGS_CHANNEL_ID, training.discord_message_id, trainingPayload(training, divName));
  }
  await resetReminder(training.id); // the "starting soon" DM goes out again for the new time
  const ids = trainingAudience(training as Training & { host_id?: string | null }, { exclude: [user.id] });
  const dmd = await dmMany(ids, trainingDelayDmPayload(training, divName));

  revalidatePath('/dashboard/trainings');
  return {
    ok: true,
    message: `${training.id} delayed by ${mins} minutes. The Discord post was updated and ${dmd} of ${ids.length} ${ids.length === 1 ? 'person' : 'people'} DMed.`,
  };
}

/**
 * Trainers only: move a training to a new date / time (UK time). Keeps its length, edits the Discord post in place
 * (no role ping) and DMs everyone booked on plus the instructor.
 */
export async function rescheduleTraining(trainingId: string, date: string, time: string, reason: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.isTrainer) return fail('Only trainers can reschedule trainings.');

  const d = String(date ?? '').trim();
  const t = String(time ?? '').trim();
  const note = String(reason ?? '').trim().slice(0, 200);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return fail('Pick a valid date.');
  if (!/^\d{2}:\d{2}$/.test(t)) return fail('Pick a start time.');

  const { data } = await supabaseAdmin.from('trainings').select('*').eq('id', trainingId).maybeSingle();
  if (!data) return fail('Training not found.');
  const current = data as Training;
  if (current.cancelled_at) return fail('This training is cancelled.');
  if (current.completed_at || new Date(current.ends_at) < new Date()) return fail('This training has already finished.');
  if (!user.trainerDepartments.includes(asDepartment(current.department))) return fail(`You don't have access to ${asDepartment(current.department)} trainings.`);

  const startsAt = londonLocalToUtc(d, t);
  if (Number.isNaN(startsAt.getTime())) return fail('Invalid date or time.');
  if (startsAt.getTime() < Date.now()) return fail('That time has already passed - pick a later time.');
  if (startsAt.getTime() === new Date(current.starts_at).getTime()) return fail('That is the time it is already booked for.');

  const durationMs = Math.max(60000, new Date(current.ends_at).getTime() - new Date(current.starts_at).getTime());
  const endsAt = new Date(startsAt.getTime() + durationMs);

  // Put the room name back before moving (it gets renamed again shortly before the new start).
  if (current.room_renamed) await restoreTrainingRoomName(current);

  const { data: row, error } = await supabaseAdmin
    .from('trainings')
    .update({
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      original_starts_at: current.original_starts_at ?? current.starts_at,
      delay_reason: note || null,
    })
    .eq('id', trainingId)
    .select('*')
    .single();
  if (error || !row) {
    console.error('Training reschedule failed:', error);
    return fail('Could not reschedule the training.');
  }
  const training = row as Training;

  // The old room may be taken at the new time: pick a free one (keeps the current one when it is still free).
  const roomId = await pickFreeRoom(training.starts_at, training.ends_at, training.id);
  if (roomId && roomId !== training.room_id) {
    const { error: roomErr } = await supabaseAdmin.from('trainings').update({ room_id: roomId }).eq('id', training.id);
    if (!roomErr) training.room_id = roomId;
  }
  await resetReminder(training.id);

  const divName = await divisionName(training.division_id);
  if (training.discord_message_id) {
    await editMessage(training.discord_channel_id || TRAININGS_CHANNEL_ID, training.discord_message_id, trainingPayload(training, divName));
  }
  const ids = trainingAudience(training as Training & { host_id?: string | null }, { exclude: [user.id] });
  const dmd = await dmMany(ids, rescheduleDmPayload(training, current.starts_at, note));

  revalidatePath('/dashboard/trainings');
  revalidatePath('/dashboard/calendar');
  revalidatePath('/trainer', 'layout');
  return {
    ok: true,
    message: `${training.id} moved to ${prettyDate(d)} at ${t} UK. The Discord post was updated and ${dmd} of ${ids.length} ${ids.length === 1 ? 'person' : 'people'} DMed.`,
  };
}

/**
 * Gold Command + management: swap the instructor (host) of a training.
 * Accepts a Discord ID / @mention (name is looked up in the server) or just a typed name.
 */
export async function changeTrainingHost(trainingId: string, who: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.canSwapHost) return fail('Only Gold Command and management can change the instructor.');

  const input = String(who ?? '').trim().slice(0, 80);
  if (!input) return fail('Enter the new instructor (Discord ID or name).');

  let newHost = input;
  const idCandidate = input.replace(/[<@!>]/g, '');
  if (/^\d{17,20}$/.test(idCandidate)) {
    const member = await getGuildMember(idCandidate);
    if (!member) return fail('That user is not in the server.');
    newHost = member.name || member.username || idCandidate;
  }

  const { data } = await supabaseAdmin.from('trainings').select('*').eq('id', trainingId).maybeSingle();
  if (!data) return fail('Training not found.');
  const current = data as Training;
  if (new Date(current.ends_at) < new Date()) return fail('This training has already finished.');
  const oldHost = current.host || 'TBD';

  const { data: row, error } = await supabaseAdmin.from('trainings').update({ host: newHost }).eq('id', trainingId).select('*').single();
  if (error || !row) {
    console.error('Training host swap failed:', error);
    return fail('Could not change the instructor.');
  }

  const training = row as Training;
  // Keep the instructor's Discord ID in step with the host name (best-effort; needs supabase/training-complete.sql).
  await supabaseAdmin.from('trainings').update({ host_id: /^\d{17,20}$/.test(idCandidate) ? idCandidate : null }).eq('id', training.id);
  const newHostId = /^\d{17,20}$/.test(idCandidate) ? idCandidate : null;
  const oldHostId = (current as Training & { host_id?: string | null }).host_id ?? null;
  (training as Training & { host_id?: string | null }).host_id = newHostId;
  if (training.discord_message_id) {
    await editMessage(training.discord_channel_id || TRAININGS_CHANNEL_ID, training.discord_message_id, trainingPayload(training, await divisionName(training.division_id)));
  }
  // DM the attendees and the old instructor about the swap, and the new instructor that they have it now.
  const audience = new Set<string>(training.attending_ids ?? []);
  if (oldHostId) audience.add(oldHostId);
  [user.id, newHostId ?? ''].forEach((id) => audience.delete(id));
  const dmd = await dmMany(Array.from(audience), hostChangeDmPayload(training, oldHost, newHost));
  if (newHostId && newHostId !== user.id) await sendDm(newHostId, newHostDmPayload(training, user.name));

  revalidatePath('/dashboard/trainings');
  return { ok: true, message: `${training.id} instructor changed from ${oldHost} to ${newHost}. ${dmd} DM${dmd === 1 ? '' : 's'} sent.` };
}

/** Trainers only: cancel a session. Edits the Discord post (no role ping) and DMs everyone booked on plus the instructor. */
export async function cancelTraining(trainingId: string, reason: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.isTrainer) return fail('Only trainers can cancel trainings.');
  const note = String(reason ?? '').trim().slice(0, 200);

  const { data } = await supabaseAdmin.from('trainings').select('*').eq('id', trainingId).maybeSingle();
  if (!data) return fail('Training not found.');
  const current = data as Training;
  if (current.cancelled_at) return fail('This training is already cancelled.');
  if (new Date(current.ends_at) < new Date()) return fail('This training has already finished.');

  const { data: row, error } = await supabaseAdmin
    .from('trainings')
    .update({ cancelled_at: new Date().toISOString(), cancel_reason: note || null })
    .eq('id', trainingId)
    .select('*')
    .single();
  if (error || !row) {
    console.error('Training cancel failed:', error);
    return fail('Could not cancel the training. Run supabase/cancel-training.sql (adds the cancelled columns) in Supabase.');
  }

  const training = row as Training;
  if (training.room_renamed) await restoreTrainingRoomName(training);
  const divName = await divisionName(training.division_id);
  // No role ping any more: the Discord post is edited to show it's cancelled and everyone involved gets a DM.
  if (training.discord_message_id) {
    await editMessage(training.discord_channel_id || TRAININGS_CHANNEL_ID, training.discord_message_id, trainingPayload(training, divName));
  }
  const ids = trainingAudience(training as Training & { host_id?: string | null }, { exclude: [user.id] });
  const dmd = await dmMany(ids, trainingCancelDmPayload(training, divName));

  revalidatePath('/dashboard/trainings');
  revalidatePath('/dashboard/calendar');
  return {
    ok: true,
    message: `${training.id} cancelled. The Discord post was updated and ${dmd} of ${ids.length} ${ids.length === 1 ? 'person' : 'people'} (attendees + instructor) DMed.`,
  };
}

export async function deleteTraining(trainingId: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.isTrainer) return fail('Only trainers can delete trainings.');

  const { data } = await supabaseAdmin.from('trainings').select('*').eq('id', trainingId).maybeSingle();
  if (!data) return fail('Training not found.');
  const training = data as Training;
  if (training.room_renamed) await restoreTrainingRoomName(training);

  if (training.discord_message_id) {
    await deleteMessage(training.discord_channel_id || TRAININGS_CHANNEL_ID, training.discord_message_id);
  }
  await supabaseAdmin.from('trainings').delete().eq('id', trainingId);

  revalidatePath('/dashboard/trainings');
  return { ok: true, message: `${trainingId} deleted.` };
}

/**
 * Trainers only: mark a session complete. Updates the Discord post and DMs the instructor asking whether anyone
 * left during it (Yes -> they pick who, and that person's training record is removed). Needs supabase/training-complete.sql.
 */
export async function completeTraining(trainingId: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.isTrainer) return fail('Only trainers can complete trainings.');

  const { data } = await supabaseAdmin.from('trainings').select('*').eq('id', trainingId).maybeSingle();
  if (!data) return fail('Training not found.');
  const current = data as Training;
  if (current.cancelled_at) return fail('This training was cancelled.');
  if (current.completed_at) return fail('This training is already marked complete.');
  if (new Date(current.starts_at).getTime() > Date.now()) return fail("This training hasn't started yet.");

  const out = await markTrainingComplete(trainingId, user.name, user.id);
  if (!out.ok) return fail(out.message);
  const training = out.training;
  const toSomeoneElse = out.dmTo !== user.id;
  const dmSent = out.dmSent;

  revalidatePath('/dashboard/trainings');
  revalidatePath('/dashboard/calendar');
  return {
    ok: true,
    message: dmSent
      ? `${training.id} marked complete. ${toSomeoneElse ? 'The instructor has' : 'You have'} been DMed to ask if anyone left.`
      : `${training.id} marked complete, but the DM could not be sent (DMs from server members must be on).`,
  };
}

/**
 * Trainers: change which roles are needed to book on (and to use the room) for a training, and the text in the
 * room's DND name. Only people with access to that training's department can edit it.
 */
export async function updateTrainingRequirements(trainingId: string, requiredRoleKeys: string[], vcLabelInput: string): Promise<ActionResult> {
  const user = await getPortalUser();
  if (!user?.isTrainer) return fail('Only trainers can change requirements.');

  const { data } = await supabaseAdmin.from('trainings').select('*').eq('id', trainingId).maybeSingle();
  if (!data) return fail('Training not found.');
  const current = data as Training;
  if (!user.trainerDepartments.includes(asDepartment(current.department))) return fail(`You don't have access to ${asDepartment(current.department)} trainings.`);
  if (current.cancelled_at || current.completed_at || new Date(current.ends_at) < new Date()) return fail('This training is over, so its requirements can no longer be changed.');

  const roles = keysToRoleIds(requiredRoleKeys ?? []);
  if (typeof roles === 'string') return fail(roles);
  const vcLabel = String(vcLabelInput ?? '').trim().slice(0, 60) || defaultVcLabel(current.title);

  const ippId = REQUESTABLE_ROLES.find((r) => r.key === 'ipp')?.roleId;
  const advId = REQUESTABLE_ROLES.find((r) => r.key === 'advanced')?.roleId;
  const { data: row, error } = await supabaseAdmin
    .from('trainings')
    .update({
      required_role_ids: roles,
      requires_ipp: !!ippId && !!advId && roles.includes(ippId) && roles.includes(advId),
      vc_label: vcLabel,
    })
    .eq('id', trainingId)
    .select('*')
    .single();
  if (error || !row) {
    console.error('Training requirements update failed:', error);
    return fail('Could not save the requirements. Run supabase/training-departments.sql in Supabase.');
  }
  const training = row as Training;

  // If the room already carries the DND name, update it to the new label.
  let renamed = false;
  if (training.room_renamed) renamed = await applyTrainingRoomName(training);

  if (training.discord_message_id) {
    await editMessage(training.discord_channel_id || TRAININGS_CHANNEL_ID, training.discord_message_id, trainingPayload(training, await divisionName(training.division_id)));
  }

  revalidatePath('/dashboard/trainings');
  revalidatePath('/trainer', 'layout');
  return {
    ok: true,
    message: `${training.id} now needs ${roles.length ? `${roles.length} role${roles.length === 1 ? '' : 's'}` : 'no roles'}. Room name: ${roomNameFor(training)}${renamed ? ' (updated now)' : ''}.`,
  };
}
