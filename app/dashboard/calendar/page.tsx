import { redirect } from 'next/navigation';
import { getPortalUser, limitedHome, supabaseAdmin } from '@/lib/portal';
import type { Division, Training } from '@/lib/portal-types';
import CalendarClient from './CalendarClient';

export const dynamic = 'force-dynamic';

// Open to everyone who can get into the portal - no trainer / role check.
export default async function CalendarPage() {
  const user = await getPortalUser();
  if (!user) redirect('/');
  if (user.limited) redirect(limitedHome(user.limited)!);

  // Keep the last 90 days so people can look back, plus everything scheduled ahead.
  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();

  const [trainingsRes, divisionsRes] = await Promise.all([
    supabaseAdmin.from('trainings').select('*').gte('starts_at', since).order('starts_at', { ascending: true }),
    supabaseAdmin.from('divisions').select('id, name').order('department').order('sort_order'),
  ]);

  return (
    <CalendarClient
      trainings={(trainingsRes.data ?? []) as Training[]}
      divisions={(divisionsRes.data ?? []) as Pick<Division, 'id' | 'name'>[]}
      loadError={trainingsRes.error ? 'Trainings table not found. Run supabase/trainings-divisions.sql in Supabase.' : null}
    />
  );
}
