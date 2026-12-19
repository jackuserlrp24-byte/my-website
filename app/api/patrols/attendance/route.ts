import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { buildPatrolCard } from '@/lib/patrol-card';
import { bookingsClosed } from '@/lib/patrol-embed';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
const TARGET_CHANNEL_ID = '1532786346920247398';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { patrolId, attendance } = body;

    if (!patrolId || !attendance) {
      return NextResponse.json({ success: false, error: 'Missing parameters' }, { status: 400 });
    }

    // Bookings are closed once the close time (5 minutes before the patrol starts) has passed: no changes at all.
    const { data: current } = await supabase.from('patrols').select('date, time').eq('id', patrolId).maybeSingle();
    if (current && bookingsClosed(current)) {
      return NextResponse.json({ success: false, error: 'Bookings for this patrol are closed.' }, { status: 403 });
    }

    const attending: string[] = attendance.attending ?? [];
    const unattending: string[] = attendance.unattending ?? [];

    const { error: upErr } = await supabase.from('patrols').update({ attending, unattending }).eq('id', patrolId);
    if (upErr) {
      console.error('Attendance save failed:', upErr.message);
      return NextResponse.json({ success: false, error: 'Could not save attendance' }, { status: 500 });
    }

    const { data: patrol } = await supabase
      .from('patrols')
      .select('discord_message_id, title, date, time, description, image_url')
      .eq('id', patrolId)
      .maybeSingle();

    if (patrol?.discord_message_id && DISCORD_BOT_TOKEN) {
      // Rebuild the whole card from the saved patrol and PATCH it. allowed_mentions stops the @everyone in the
      // message from pinging again.
      const isTest = /^\[test\]/i.test(patrol.title ?? '');
      const card = await buildPatrolCard({
        title: patrol.title ?? '',
        date: patrol.date ?? '',
        time: patrol.time ?? '',
        description: patrol.description,
        imageUrl: patrol.image_url,
        attending,
        unattending,
        mentionEveryone: !isTest,
        isTest,
      });

      const res = await fetch(`https://discord.com/api/v10/channels/${TARGET_CHANNEL_ID}/messages/${patrol.discord_message_id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(card.content ? { content: card.content } : {}), embeds: card.embeds, components: card.components, allowed_mentions: { parse: [] } }),
      });
      if (!res.ok) console.error('Patrol card update failed:', res.status, await res.text().catch(() => ''));
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error updating attendance:', error);
    return NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 });
  }
}
