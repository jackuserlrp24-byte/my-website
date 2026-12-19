import { NextResponse } from 'next/server';
import { syncWhitelistAddOnRoles } from '@/lib/whitelist-roles';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Gives the two add-on roles to everyone who has the whitelist role. Hit it every minute: `Authorization: Bearer $CRON_SECRET`. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    return NextResponse.json(await syncWhitelistAddOnRoles());
  } catch (err) {
    console.error('Whitelist role sync failed:', err);
    return NextResponse.json({ error: String((err as Error).message ?? err) }, { status: 500 });
  }
}
