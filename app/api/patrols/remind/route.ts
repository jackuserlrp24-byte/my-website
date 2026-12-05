import { NextResponse } from 'next/server';
import { sendPatrolReminders } from '@/lib/patrol-remind';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// Optional stand-alone endpoint. The same check also runs inside /api/trainings/room-check, so if that is already
// being hit every minute you don't need to schedule this one as well.
// If you set CRON_SECRET, send it as "Authorization: Bearer <secret>".
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  return NextResponse.json({ ok: true, ...(await sendPatrolReminders()) });
}
