import { NextResponse } from 'next/server';
import { timingSafeEqual } from '@/lib/edge-crypto';
import { getControl, saveState } from '@/lib/fivem-control';

export const dynamic = 'force-dynamic';

// CO-WeatherSystem (FiveM) calls this every few seconds.
//   POST { weather, hour, minute, frozen }  ->  the wanted weather / freeze / time (each with a seq the game applies once)
// Auth: "Authorization: Bearer <FIVEM_MOD_SECRET>" - the same secret CO-PortalSync uses. Stays closed if it is not set.
function authorised(req: Request): boolean {
  const secret = process.env.FIVEM_MOD_SECRET;
  if (!secret) return false;
  const given = req.headers.get('authorization') ?? '';
  const expected = `Bearer ${secret}`;
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(req: Request) {
  if (!process.env.FIVEM_MOD_SECRET) return NextResponse.json({ error: 'FIVEM_MOD_SECRET is not set.' }, { status: 503 });
  if (!authorised(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const b = (await req.json()) as { weather?: unknown; hour?: unknown; minute?: unknown; frozen?: unknown };
    await saveState({
      weather: String(b.weather ?? 'UNKNOWN').slice(0, 20),
      hour: Math.max(0, Math.min(23, Number(b.hour) || 0)),
      minute: Math.max(0, Math.min(59, Number(b.minute) || 0)),
      frozen: b.frozen === true,
      reportedAt: Date.now(),
    });
  } catch {
    // a bad body must not stop the game server getting its orders
  }
  const c = await getControl();
  return NextResponse.json({ weather: c.weather, freeze: c.freeze, time: c.time }, { headers: { 'Cache-Control': 'no-store' } });
}
