import { NextResponse } from 'next/server';
import { cleanupTrainings, londonHour } from '@/lib/training-cleanup';
import { clearFinishedPatrolPosts } from '@/lib/patrol-cleanup';

export const dynamic = 'force-dynamic';

/**
 * Daily 12:00 AM (London) training cleanup.
 * vercel.json fires this at BOTH 23:00 and 00:00 UTC; only the run that lands on London midnight does any work,
 * so it stays correct across BST / GMT changes.
 *
 * Manual use (needs the secret):  GET /api/cron/training-cleanup?dry=1     preview, deletes nothing
 *                                 GET /api/cron/training-cleanup?force=1   run now regardless of the hour
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(req.url);
  const dry = url.searchParams.get('dry') === '1';
  const force = url.searchParams.get('force') === '1' || dry;

  if (!force && londonHour() !== 0) {
    return NextResponse.json({ ok: true, skipped: 'Not London midnight' });
  }

  try {
    const trainings = await cleanupTrainings({ dryRun: dry });
    // Patrol posts used to be cleared by the old /api/trainings/cleanup route; keep doing it here.
    const patrols = dry ? null : await clearFinishedPatrolPosts();
    return NextResponse.json({
      ok: true,
      ...trainings,
      ...(patrols ? { patrolPosts: patrols.patrols, patrolsFailed: patrols.failed } : {}),
    });
  } catch (err) {
    console.error('Training cleanup failed:', err);
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : 'Cleanup failed' }, { status: 500 });
  }
}
