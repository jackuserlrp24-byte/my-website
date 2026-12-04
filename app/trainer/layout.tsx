import { redirect } from 'next/navigation';
import { PanelGate } from '@/app/components/MaintenanceGates';
import StandaloneShell from '@/app/components/StandaloneShell';
import { getPortalUser } from '@/lib/portal';

export const dynamic = 'force-dynamic';

// The Trainer page: a page of its own (not inside the dashboard layout), like Command and Staff, so it opens fast
// and you don't see the dashboard header. Each service (MET / LAS / LFB) only opens for the people allowed to use it.
export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await getPortalUser();
  if (!user) redirect('/');
  if (!user.isTrainer || user.trainerDepartments.length === 0) redirect('/dashboard');

  return (
    <StandaloneShell title="Trainer Panel" backHref={user.limited ? null : '/dashboard'}>
      <PanelGate panel="trainer">{children}</PanelGate>
    </StandaloneShell>
  );
}
