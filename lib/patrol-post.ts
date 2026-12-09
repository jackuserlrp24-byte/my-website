import { revalidatePath } from 'next/cache';
import { supabaseAdmin } from '@/lib/portal';
import { clearChannelMessages, deleteMessageChecked } from '@/lib/discord';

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
  const date = formData.get('date') as string;
  const startTime = formData.get('startTime') as string;
  const endTime = formData.get('endTime') as string;
  const description = formData.get('description') as string;
  const imageUrl = formData.get('imageUrl') as string;

  if (!title) return { ok: false, message: 'Give the patrol a title.' };

  const countRes = await supabaseAdmin.from('patrols').select('id', { count: 'exact', head: true });
  const nextNum = (countRes.count || 0) + 1;
  const patrolId = `PAT-${nextNum < 10 ? `00${nextNum}` : nextNum < 100 ? `0${nextNum}` : nextNum}`;

  const timeString = `${startTime || 'TBD'}\n${endTime || 'TBD'}`;
  const portalLink = 'https://www.centraloperationsportal.com/dashboard/patrols';

  const embed: any = {
    title: title || 'Patrol Shift',
    description: description || 'No additional details provided.',
    color: 5793266,
    fields: [
      { name: 'Shift ID', value: patrolId, inline: true },
      { name: 'Date', value: date || 'TBD', inline: true },
      { name: 'Time', value: timeString, inline: true },
      { name: 'Status', value: 'UPCOMING', inline: false },
      { name: 'Booked On (0)', value: 'No personnel booked on yet.', inline: true },
      { name: 'Not Attending (0)', value: 'No personnel marked absent.', inline: true }
    ],
    footer: {
      text: 'Central Operations Portal'
    },
    timestamp: new Date().toISOString()
  };

  // Attach banner image to Discord embed if provided
  if (imageUrl) {
    embed.image = { url: imageUrl };
  }

  const components = [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: 'Book On',
          custom_id: 'patrol_book_on'
        },
        {
          type: 2,
          style: 4,
          label: 'Not Attending',
          custom_id: 'patrol_not_attending'
        },
        {
          type: 2,
          style: 5,
          label: 'View Portal',
          url: portalLink
        }
      ]
    }
  ];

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
      body: JSON.stringify({
        ...(isTest ? { allowed_mentions: { parse: [] } } : { content: '@everyone' }),
        embeds: [embed],
        components
      })
    });
    if (res.ok) {
      const msgData = await res.json();
      discordMessageId = msgData.id;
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

  revalidatePath('/staff');
  revalidatePath('/staff/patrols');
  revalidatePath('/dashboard/patrols');
  return {
    ok: true,
    message: discordMessageId ? `${patrolId} ${isTest ? 'test patrol posted (no ping)' : 'posted'} to Discord and the portal.${clearNote}` : `${patrolId} saved, but it could not be posted to Discord.`,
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
