import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { editPatrolMessage } from '@/lib/patrol-v2';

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

    const { error: upErr } = await supabase.from('patrols').update({ attending, unattending }).eq('id', patrolId);
    if (upErr) {
      console.error('Attendance save failed:', upErr.message);
      return NextResponse.json({ success: false, error: 'Could not save attendance' }, { status: 500 });
    }

    const { data: patrol } = await supabase
      .from('patrols')
      .select('discord_message_id, title, date, time, description, image_url, status')
      .eq('id', patrolId)
      .maybeSingle();

    if (patrol?.discord_message_id && DISCORD_BOT_TOKEN) {
      // Rebuild the whole card from the saved patrol. Edits never re-ping @everyone.
      await editPatrolMessage(TARGET_CHANNEL_ID, patrol.discord_message_id, {
        title: patrol.title ?? '',
        date: patrol.date ?? '',
        time: patrol.time ?? '',
        description: patrol.description,
        imageUrl: patrol.image_url,
        attending,
        unattending,
        isTest: /^\[test\]/i.test(patrol.title ?? ''),
        cancelled: /cancel/i.test(patrol.status ?? ''),
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error updating attendance:', error);
    return NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 });
  }
}
