import { NextResponse } from 'next/server';
import { timingSafeEqual } from '@/lib/edge-crypto';
import { handleDetection } from '@/lib/anticheat';

export const dynamic = 'force-dynamic';

// Called by the co-anticheat FiveM resource. Auth: "Authorization: Bearer <FIVEM_MOD_SECRET>" (same secret as the staff menu).

function authorised(req: Request): boolean {
  const secret = process.env.FIVEM_MOD_SECRET;
  if (!secret) return false;
  const given = req.headers.get('authorization') ?? '';
  const expected = `Bearer ${secret}`;
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

export async function POST(req: Request) {
  if (!process.env.FIVEM_MOD_SECRET) return NextResponse.json({ error: 'FIVEM_MOD_SECRET is not set on the website.' }, { status: 503 });
  if (!authorised(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  const discordId = clean(body.discordId, 25);
  const type = clean(body.type, 60);
  if (!/^\d{17,20}$/.test(discordId)) return NextResponse.json({ error: 'Invalid discordId' }, { status: 400 });
  if (!type) return NextResponse.json({ error: 'Missing type' }, { status: 400 });

  const result = await handleDetection({
    discordId,
    username: clean(body.username, 80) || 'Unknown',
    license: clean(body.license, 80),
    type,
    detail: clean(body.detail, 400),
    severity: body.severity === 'ban' ? 'ban' : 'strike',
  });

  return NextResponse.json({ success: true, ...result });
}
