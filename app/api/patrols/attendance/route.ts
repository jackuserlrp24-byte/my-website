import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { buildPatrolCard, patrolCardForm } from '@/lib/patrol-card';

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

    const attending: string[] = attendance.attending ?? [];
    const unattending: string[] = attendance.unattending ?? [];

    await supabase
      .from('patrols')
      .update({ attending, unattending })
      .eq('id', patrolId);

    const { data: patrol } = await supabase
      .from('patrols')
      .select('discord_message_id, title, date, time, description, image_url')
      .eq('id', patrolId)
      .maybeSingle();

    if (patrol?.discord_message_id && DISCORD_BOT_TOKEN) {
      // The patrol post is a rendered PNG card, so rebuild the whole image from the saved patrol and PATCH it.
      // allowed_mentions stops the @everyone in the message from pinging again.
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

      // multipart: the card is a PNG attachment. Do not set Content-Type yourself - fetch adds the boundary.
      const res = await fetch(`https://discord.com/api/v10/channels/${TARGET_CHANNEL_ID}/messages/${patrol.discord_message_id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` },
        body: patrolCardForm(card, { allowed_mentions: { parse: [] } }),
      });
      if (!res.ok) console.error('Patrol card update failed:', res.status, await res.text().catch(() => ''));
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error updating attendance:', error);
    return NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 });
  }
}
