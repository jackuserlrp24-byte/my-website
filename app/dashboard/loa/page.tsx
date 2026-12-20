import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getPortalUser, limitedHome, supabaseAdmin } from '@/lib/portal';
import { syncLoas, type LoaRequest } from '@/lib/loa';
import { commandTeamOf } from '@/lib/loa-notify';
import { londonToday, prettyDate } from '@/lib/london-time';

export const dynamic = 'force-dynamic';

type PublicLoa = Pick<LoaRequest, 'id' | 'discord_id' | 'username' | 'display_name' | 'start_date' | 'end_date' | 'status'>;

// Open to everyone who can get into the portal. Shows WHO is away and WHEN only - the reason is never sent to this page.
export default async function LoaOverviewPage() {
  const user = await getPortalUser();
  if (!user) redirect('/');
  if (user.limited) redirect(limitedHome(user.limited)!);

  try {
    await syncLoas(); // keeps statuses and [LOA] names current
  } catch (err) {
    console.error('LOA sync failed:', err);
  }

  const today = londonToday();
  const { data, error } = await supabaseAdmin
    .from('loa_requests')
    .select('id,discord_id,username,display_name,start_date,end_date,status')
    .in('status', ['active', 'approved'])
    .gte('end_date', today)
    .order('start_date', { ascending: true });

  const rows = (data ?? []) as PublicLoa[];
  const onLeave = rows.filter((r) => r.status === 'active');
  const upcoming = rows.filter((r) => r.status === 'approved');
  const nameOf = (r: PublicLoa) => r.display_name || r.username || r.discord_id;

  // Met / LAS / LFB / Civ Command members get their team name as the title (same rule as the LOA log).
  const teams = new Map<string, string | null>();
  await Promise.all(
    Array.from(new Set(rows.map((r) => r.discord_id))).map(async (id) => teams.set(id, await commandTeamOf(id).catch(() => null)))
  );

  const Row = ({ r, label, style }: { r: PublicLoa; label: string; style: string }) => (
    <div className="bg-neutral-950 border border-neutral-800 p-3 flex flex-wrap items-center justify-between gap-2">
      <div className="text-xs text-neutral-300">
        {teams.get(r.discord_id) && <span className="block text-[10px] font-mono text-[#5865F2] uppercase tracking-widest mb-0.5">{teams.get(r.discord_id)}</span>}
        <span className="font-mono font-bold">{nameOf(r)}</span>
        <span className="text-neutral-500"> - </span>
        {prettyDate(r.start_date)} → {prettyDate(r.end_date)}
      </div>
      <span className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 border ${style}`}>{label}</span>
    </div>
  );

  return (
    <main className="flex flex-col px-8 mt-6 max-w-[1450px] mx-auto w-full gap-6 pb-16 select-none antialiased">
      <div className="w-full bg-neutral-900 border border-neutral-800 p-6 shadow-2xl relative overflow-hidden flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="absolute top-0 left-0 right-0 h-1 bg-[#5865F2]" />
        <div>
          <span className="text-[10px] font-mono text-[#5865F2] tracking-widest uppercase block mb-1">Central Operations</span>
          <h2 className="text-2xl font-bold tracking-tight text-neutral-100">Leave of Absence</h2>
          <p className="text-xs text-neutral-400 mt-1">Who is away right now and who has leave coming up. Reasons are private.</p>
        </div>
        <Link href="/dashboard" className="px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-mono font-medium uppercase tracking-wider">
          Back to Dashboard
        </Link>
      </div>

      {error && <div className="border p-3 text-xs font-mono bg-red-500/10 border-red-500/30 text-red-300">Could not load LOAs.</div>}

      <div className="bg-neutral-900 border border-neutral-800 p-6">
        <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider mb-4">On leave now ({onLeave.length})</h3>
        {onLeave.length === 0 ? (
          <p className="text-xs font-mono text-neutral-500">Nobody is on LOA right now.</p>
        ) : (
          <div className="flex flex-col gap-2">{onLeave.map((r) => <Row key={r.id} r={r} label="on leave" style="text-amber-300 border-amber-500/30" />)}</div>
        )}
      </div>

      <div className="bg-neutral-900 border border-neutral-800 p-6">
        <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider mb-4">Upcoming ({upcoming.length})</h3>
        {upcoming.length === 0 ? (
          <p className="text-xs font-mono text-neutral-500">No LOAs scheduled.</p>
        ) : (
          <div className="flex flex-col gap-2">{upcoming.map((r) => <Row key={r.id} r={r} label="scheduled" style="text-sky-300 border-sky-500/30" />)}</div>
        )}
      </div>
    </main>
  );
}
