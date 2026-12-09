import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/portal';
import { timingSafeEqual } from '@/lib/edge-crypto';
import { sendPatrolReminders } from '@/lib/patrol-remind';

export const dynamic = 'force-dynamic';

// The CO-PortalSync FiveM resource POSTs the player list here every 5s.
// It is stored in portal_settings (not in memory): on Vercel each request can hit a different server instance,
// so a module-level variable made the status flip between online/offline.
// Auth: if FIVEM_MOD_SECRET is set, the POST must send "Authorization: Bearer <FIVEM_MOD_SECRET>" (CO-PortalSync v1.2 does).
const KEY = 'fivem_live_status';
const STALE_MS = 20000;

function authorised(req: Request): boolean {
  const secret = process.env.FIVEM_MOD_SECRET;
  if (!secret) return true; // not configured: stay open so the status keeps working
  const given = req.headers.get('authorization') ?? '';
  const expected = `Bearer ${secret}`;
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// The game server hits this every 5s, so it doubles as the heartbeat for the patrol "starts in 5 minutes" ping
// (no external cron needed). Each patrol is claimed in the database before it is sent, so it only ever pings once.
let lastReminderCheck = 0;
async function checkPatrolReminders() {
  const now = Date.now();
  if (now - lastReminderCheck < 10000) return;
  lastReminderCheck = now;
  try {
    await sendPatrolReminders();
  } catch (e) {
    console.error('Patrol reminder check failed:', e);
  }
}

export async function POST(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const body = await req.json();
    const players = (Array.isArray(body.players) ? body.players : [])
      .slice(0, 300)
      .map((p: { id?: unknown; name?: unknown; ping?: unknown }) => ({
        id: Number(p.id) || 0,
        name: String(p.name ?? 'Unknown').slice(0, 60),
        ping: Number(p.ping) || 0,
      }));
    const value = JSON.stringify({ players, maxClients: Number(body.maxClients) || 64, lastUpdated: Date.now() });
    const { error } = await supabaseAdmin.from('portal_settings').upsert({ key: KEY, value, updated_at: new Date().toISOString() });
    if (error) {
      console.error('server-status save failed:', error.message);
      return NextResponse.json({ error: 'Could not save status' }, { status: 500 });
    }
    await checkPatrolReminders();
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }
}

export async function GET() {
  await checkPatrolReminders(); // anyone with the portal open also keeps the reminder on time
  const headers = { 'Cache-Control': 'no-store' };
  const { data } = await supabaseAdmin.from('portal_settings').select('value').eq('key', KEY).maybeSingle();
  let live: { players: { id: number; name: string; ping: number }[]; maxClients: number; lastUpdated: number } | null = null;
  try {
    live = data?.value ? JSON.parse(data.value) : null;
  } catch {}
  const online = !!live && Date.now() - live.lastUpdated <= STALE_MS;
  return NextResponse.json(
    { isOnline: online, players: online ? live!.players : [], maxClients: live?.maxClients ?? 64 },
    { headers }
  );
}
