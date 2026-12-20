import { redirect } from 'next/navigation';
import { getPortalUser } from '@/lib/portal';
import { londonToday } from '@/lib/london-time';
import LoaForm from './LoaForm';

export const dynamic = 'force-dynamic';

export default async function LoaPage() {
  const user = await getPortalUser();
  // Everyone logged in can see who is on LOA; only staff can send one from this page.
  if (user && !user.canStaff) redirect('/dashboard/loa');

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-200 p-6 flex justify-center">
      <div className="w-full max-w-2xl">
        {!user ? (
          <p className="text-xs font-mono text-neutral-400">Please log in to the portal to send an LOA.</p>
        ) : !user.canStaff ? (
          <p className="text-xs font-mono text-neutral-400">Only staff can send an LOA from this page.</p>
        ) : (
          <LoaForm today={londonToday()} />
        )}
      </div>
    </main>
  );
}
