import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getPortalUser, supabaseAdmin } from '@/lib/portal';
import { DEPARTMENT_LABELS, TRAINING_DEPARTMENTS, asDepartment, type TrainingDepartment } from '@/lib/training-departments';
import type { Training } from '@/lib/portal-types';

export const dynamic = 'force-dynamic';

const CARDS: Record<TrainingDepartment, { description: string; accentColor: string; badgeColor: string; locked: string }> = {
  MET: {
    description: 'Post Metropolitan Police trainings from templates, set the roles needed to attend, manage role requests and training bars.',
    accentColor: 'bg-blue-600',
    badgeColor: 'text-blue-400 bg-blue-500/10 border-blue-500/30',
    locked: 'MET trainers only',
  },
  LAS: {
    description: 'Post London Ambulance Service trainings and set the roles needed to attend.',
    accentColor: 'bg-emerald-600',
    badgeColor: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    locked: 'LAS trainers only',
  },
  LFB: {
    description: 'Post London Fire Brigade trainings and set the roles needed to attend.',
    accentColor: 'bg-amber-600',
    badgeColor: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
    locked: 'LFB trainers only',
  },
  CIV: {
    description: 'Post Trained Civilian trainings from the civilian template and set the roles needed to attend.',
    accentColor: 'bg-sky-600',
    badgeColor: 'text-sky-400 bg-sky-500/10 border-sky-500/30',
    locked: 'Civilian command only',
  },
};

export default async function TrainerHubPage() {
  const user = await getPortalUser();
  if (!user) redirect('/');
  if (!user.isTrainer || user.trainerDepartments.length === 0) redirect('/dashboard');

  // Upcoming trainings per section, shown on each card.
  const { data } = await supabaseAdmin
    .from('trainings')
    .select('department')
    .gte('ends_at', new Date().toISOString())
    .is('cancelled_at', null)
    .is('completed_at', null);
  const upcoming: Record<string, number> = {};
  for (const t of (data ?? []) as Pick<Training, 'department'>[]) {
    const d = asDepartment(t.department);
    upcoming[d] = (upcoming[d] ?? 0) + 1;
  }

  return (
    <div className="flex flex-col px-8 mt-4 max-w-[1450px] mx-auto w-full gap-6 pb-16 select-none font-mono antialiased">
      <div className="w-full bg-neutral-900 border border-neutral-800 p-6 shadow-xl relative overflow-hidden flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="absolute top-0 left-0 right-0 h-1 bg-[#5865F2]" />
        <div>
          <span className="text-[10px] text-[#5865F2] tracking-widest uppercase block mb-1">Trainer Hub</span>
          <h2 className="text-2xl font-bold tracking-tight text-neutral-100">Trainer Panels</h2>
          <p className="text-xs text-neutral-400 mt-1 font-sans">
            Pick a service to post trainings, change what roles are needed to attend and manage its training rooms.
          </p>
        </div>
        <Link
          href="/dashboard/trainings"
          className="px-4 py-2 border border-neutral-700 hover:bg-neutral-800 text-neutral-300 text-[11px] uppercase tracking-wider"
        >
          View Trainings
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
        {TRAINING_DEPARTMENTS.map((d) => {
          const card = CARDS[d];
          const available = user.trainerDepartments.includes(d);
          const count = upcoming[d] ?? 0;
          return (
            <div
              key={d}
              className="bg-neutral-900 border border-neutral-800 p-6 shadow-lg flex flex-col justify-between relative overflow-hidden hover:border-neutral-700 transition-colors"
            >
              <div className={`absolute top-0 left-0 right-0 h-1 ${card.accentColor}`} />
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className={`px-2.5 py-1 text-[10px] font-bold border rounded-sm inline-block ${card.badgeColor}`}>{d}</span>
                  {available && (
                    <span className="text-[10px] text-neutral-500 uppercase">
                      {count} upcoming
                    </span>
                  )}
                </div>
                <div>
                  <h3 className="text-base font-bold text-neutral-100 tracking-tight mb-2">{DEPARTMENT_LABELS[d]} Training</h3>
                  <p className="text-xs text-neutral-400 font-sans leading-relaxed">{card.description}</p>
                </div>
              </div>
              <div className="pt-6 mt-6 border-t border-neutral-800">
                {available ? (
                  <Link
                    href={`/trainer/${d.toLowerCase()}`}
                    className="w-full py-2.5 bg-neutral-950 hover:bg-neutral-800 border border-neutral-700 text-neutral-200 text-xs font-semibold uppercase tracking-wider transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    Open Trainer Panel &rarr;
                  </Link>
                ) : (
                  <div className="w-full py-2.5 border border-neutral-800 text-neutral-600 text-xs font-semibold uppercase tracking-wider flex items-center justify-center">
                    {card.locked}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
