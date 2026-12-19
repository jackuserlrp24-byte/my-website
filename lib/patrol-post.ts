import { revalidatePath } from 'next/cache';
import { supabaseAdmin } from '@/lib/portal';
import { clearChannelMessages, deleteMessage, deleteMessageChecked, postMessage } from '@/lib/discord';
import { daysBetween, isRealDate, londonToday, prettyDate, weekdayInText, weekdayOf } from '@/lib/london-time';
import { parsePatrolDate } from '@/lib/patrol-cleanup';
import { buildTimeString } from '@/lib/patrol-embed';
import { buildPatrolCard } from '@/lib/patrol-card';
import { randomPatrolBanner } from '@/lib/patrol-banners';

const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
const TARGET_CHANNEL_ID = '1532786346920247398';

/** Deletes the "starts in 5 minutes" reminder message(s) of one patrol, or of every patrol when no id is given. */
async function deleteReminders(patrolId?: string): Promise<void> {
  try {
    let q = supabaseAdmin.from('patrols').select('id, reminder_message_id').not('reminder_message_id', 'is', null);
    if (patrolId) q = q.eq('id', patrolId);
    const { data, error } = await q;
    if (error || !data?.length) return; // column missing (run patrols.sql) or nothing to delete
    for (const r of data as { id: string; reminder_message_id: string }[]) {
      if (await deleteMessageChecked(TARGET_CHANNEL_ID, r.reminder_message_id)) {
        await supabaseAdmin.from('patrols').update({ reminder_message_id: null }).eq('id', r.id);
      }
    }
  } catch (e) {
    console.error('Could not delete patrol reminders:', e);
  }
}

/** Creates a patrol: posts the Discord embed (with Book On / Not Attending buttons) and saves it to the portal. */
export async function postPatrol(formData: FormData): Promise<{ ok: boolean; message: string }> {
  const isTest = formData.get('test') === 'on'; // test patrol: no @everyone ping, nobody is notified
  const rawTitle = formData.get('title') as string;
  const title = isTest && rawTitle && !/^\[test\]/i.test(rawTitle) ? `[TEST] ${rawTitle}` : rawTitle;
  const rawDate = String(formData.get('date') ?? '');
  const startTime = formData.get('startTime') as string;
  const endTime = formData.get('endTime') as string;
  const description = formData.get('description') as string;
  // No image given: pick one of the built-in banners at random. It is saved as 'banner:N' in image_url, so later edits keep it.
  const imageUrl = (formData.get('imageUrl') as string)?.trim() || randomPatrolBanner();

  if (!title) return { ok: false, message: 'Give the patrol a title.' };

  // The date is typed in by hand ("Monday 12 December"). Work out the real calendar date, refuse days that
  // have already gone, and if the weekday they wrote does not match the date, fix the weekday to the right one.
  const iso = parsePatrolDate(rawDate, new Date());
  if (!iso || !isRealDate(iso)) return { ok: false, message: `Could not read the date "${rawDate}". Write it like "Saturday, 2 January".` };
  if (daysBetween(londonToday(), iso) < 0) {
    return { ok: false, message: `${prettyDate(iso)} has already passed - pick today or a day in the future.` };
  }
  const date = prettyDate(iso); // always the right weekday for that date
  const wrote = weekdayInText(rawDate);
  const dayFix = wrote && wrote !== weekdayOf(iso) ? ` (You wrote ${wrote}, but that date is a ${weekdayOf(iso)} - it was posted as ${weekdayOf(iso)}.)` : '';

  // Next number = highest existing PAT-### + 1. (Not a row count: old patrols are deleted when a new one is posted,
  // so counting rows would hand out the same id twice.)
  const idRes = await supabaseAdmin.from('patrols').select('id');
  const highest = (idRes.data ?? []).reduce((max, r: { id: string }) => Math.max(max, Number(/^PAT-(\d+)$/.exec(r.id)?.[1] ?? 0)), 0);
  const nextNum = highest + 1;
  const patrolId = `PAT-${nextNum < 10 ? `00${nextNum}` : nextNum < 100 ? `0${nextNum}` : nextNum}`;

  const closeTime = String(formData.get('closeTime') ?? '').trim(); // optional "bookings close" time; defaults to 30 min before the start
  const timeString = buildTimeString(startTime, endTime, closeTime);
  const card = await buildPatrolCard({ title, date, iso, time: timeString, description, imageUrl, attending: [], unattending: [], mentionEveryone: !isTest, isTest });

  let discordMessageId = null;
  let clearNote = '';
  if (DISCORD_BOT_TOKEN) {
    await deleteReminders(); // the old patrols' reminders go too
    // A new patrol announcement wipes the patrol channel first, so only the newest patrol is showing.
    try {
      const cleared = await clearChannelMessages(TARGET_CHANNEL_ID);
      clearNote = cleared.error ? ` Could not clear the old messages: ${cleared.error}.` : cleared.removed ? ` Cleared ${cleared.removed} old message${cleared.removed === 1 ? '' : 's'}.` : '';
      // Those old posts are gone, so forget their message ids.
      if (!cleared.error) await supabaseAdmin.from('patrols').update({ discord_message_id: null }).not('discord_message_id', 'is', null);
    } catch (e) {
      console.error('Could not clear the patrol channel:', e);
      clearNote = ' Could not clear the old messages.';
    }
    const res = await fetch(`https://discord.com/api/v10/channels/${TARGET_CHANNEL_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' },
      // A normal embed message: @everyone (Server - Organised Patrol only) or the test notice in `content`, the card in
      // `embeds`, buttons in `components`.
      body: JSON.stringify({
        ...(card.content ? { content: card.content } : {}),
        embeds: card.embeds,
        components: card.components,
        allowed_mentions: { parse: [] }, // embed text never pings
      })
    });
    if (res.ok) {
      const msgData = await res.json();
      discordMessageId = msgData.id;
      // The @everyone inside the embed is display only. To actually notify people, send a bare @everyone and delete it
      // straight away (nothing is left in the channel). Set PATROL_PING=off to skip it.
      if (card.pingEveryone && (process.env.PATROL_PING ?? 'on').toLowerCase() !== 'off') {
        const pingId = await postMessage(TARGET_CHANNEL_ID, { content: '@everyone', allowed_mentions: { parse: ['everyone'] } });
        if (pingId) await deleteMessage(TARGET_CHANNEL_ID, pingId);
      }
    } else {
      console.error('Patrol post failed:', res.status, await res.text().catch(() => ''));
    }
  }

  const { error } = await supabaseAdmin.from('patrols').insert({
    id: patrolId,
    discord_message_id: discordMessageId,
    title,
    date,
    time: timeString,
    description,
    image_url: imageUrl || null,
    status: 'UPCOMING',
    attending: [],
    unattending: []
  });

  if (error) {
    console.error('Supabase patrol insert error:', error.message);
    return { ok: false, message: 'Could not save the patrol. Try again.' };
  }

  // The new patrol is saved, so the old ones can go from the portal too (their Discord messages and reminders were
  // already removed above). Set PATROL_DELETE_OLD=off to keep old patrols in the portal.
  let removedNote = '';
  if ((process.env.PATROL_DELETE_OLD ?? 'on').toLowerCase() !== 'off') {
    const { data: removed, error: delErr } = await supabaseAdmin.from('patrols').delete().neq('id', patrolId).select('id');
    if (delErr) {
      console.error('Could not delete old patrols from the portal:', delErr.message);
      removedNote = ' Could not remove the old patrols from the portal.';
    } else if (removed?.length) {
      removedNote = ` Removed ${removed.length} old patrol${removed.length === 1 ? '' : 's'} from the portal.`;
    }
  }

  revalidatePath('/staff');
  revalidatePath('/staff/patrols');
  revalidatePath('/dashboard/patrols');
  return {
    ok: true,
    message: (discordMessageId ? `${patrolId} ${isTest ? 'test patrol posted (no ping)' : 'posted'} to Discord and the portal.${clearNote}${removedNote}` : `${patrolId} saved, but it could not be posted to Discord.`) + dayFix,
  };
}


/** Deletes a patrol from the portal AND removes the message it posted in the Discord patrol channel. */
export async function removePatrol(id: string): Promise<{ ok: boolean; message: string }> {
  const { data: row, error: findErr } = await supabaseAdmin.from('patrols').select('id, discord_message_id').eq('id', id).maybeSingle();
  if (findErr) return { ok: false, message: 'Could not look that patrol up. Try again.' };
  if (!row) return { ok: false, message: 'That patrol no longer exists.' };

  await deleteReminders(id);
  let discordGone = true;
  if (row.discord_message_id) discordGone = await deleteMessageChecked(TARGET_CHANNEL_ID, row.discord_message_id);

  const { error } = await supabaseAdmin.from('patrols').delete().eq('id', id);
  if (error) return { ok: false, message: 'Could not delete the patrol. Try again.' };

  revalidatePath('/staff');
  revalidatePath('/staff/patrols');
  revalidatePath('/dashboard/patrols');
  return {
    ok: true,
    message: discordGone ? `${id} deleted from the portal and Discord.` : `${id} deleted from the portal, but the Discord message could not be removed - delete it by hand.`,
  };
}

/** The most recent patrols (any age) for the staff delete list. */
export async function recentPatrols(): Promise<{ id: string; title: string; date: string; created_at: string | null }[]> {
  const { data } = await supabaseAdmin.from('patrols').select('id, title, date, created_at').order('created_at', { ascending: false }).limit(30);
  return (data ?? []) as { id: string; title: string; date: string; created_at: string | null }[];
}
