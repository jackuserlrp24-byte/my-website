import { NextResponse } from 'next/server';
import { sendTrainingReminders } from '@/lib/training-notify';
import { cleanupTrainings } from '@/lib/training-cleanup';

import { wipeDone } from '@/lib/dev-todo';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * One job for all the training housekeeping. Hit it every 1-5 minutes:
 *   1. DMs attendees + the instructor that a training is about to start (replaces the role ping at start).
 *   2. Deletes trainings one hour after they finish, from the portal and from the Discord channel.
 * Auth: `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends this automatically when CRON_SECRET is set).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const out: Record<string, unknown> = {};
  try {
    out.reminders = await sendTrainingReminders();
  } catch (err) {
    console.error('Training reminders failed:', err);
    out.remindersError = String((err as Error).message ?? err);
  }
  try {
    out.cleanup = await cleanupTrainings();
  } catch (err) {
    console.error('Training cleanup failed:', err);
    out.cleanupError = String((err as Error).message ?? err);
  }
  try {
    await wipeDone(); // clears finished to-dos after 12am UK
  } catch (err) {
    console.error('To-do wipe failed:', err);
  }
  return NextResponse.json(out);
}
