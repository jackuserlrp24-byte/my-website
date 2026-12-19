import { createClient } from '@supabase/supabase-js';
import { buildPatrolCard } from '@/lib/patrol-card';

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
const TARGET_CHANNEL_ID = '1532786346920247398';

/**
 * Re-draws a patrol's Discord post so Book On / Not Attending are greyed out once bookings have closed
 * (buildPatrolCard disables them by itself when the time has passed). Only the buttons are sent; the embed is untouched.
 *
 * Called when someone presses a button after the close time. Discord cannot grey buttons out on its own at a set
 * time, so also call this from the job that sends the "starts in 5 minutes" reminder to shut them right on time.
 */
export async function closePatrolBookings(patrolId: string): Promise<void> {
  if (!DISCORD_BOT_TOKEN) return;
  const { data: p } = await supabase
    .from('patrols')
    .select('discord_message_id, title, date, time, description, image_url, attending, unattending')
    .eq('id', patrolId)
    .maybeSingle();
  if (!p?.discord_message_id) return;

  const card = await buildPatrolCard({
    title: p.title ?? '', date: p.date ?? '', time: p.time ?? '', description: p.description, imageUrl: p.image_url,
    attending: p.attending ?? [], unattending: p.unattending ?? [],
  });
  const res = await fetch(`https://discord.com/api/v10/channels/${TARGET_CHANNEL_ID}/messages/${p.discord_message_id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ components: card.components, allowed_mentions: { parse: [] } }),
  });
  if (!res.ok) console.error('Could not close patrol bookings:', res.status, await res.text().catch(() => ''));
}
