import { redirect } from 'next/navigation';
import StandaloneShell from '@/app/components/StandaloneShell';
import { getDiscordSession } from '@/lib/discord-session';
import DutyGuideSidebar from './DutyGuideSidebar';

export const dynamic = 'force-dynamic';

// Standalone page like the Staff Panel: its own frame, opens fast, any logged-in member can read it.
export default async function Layout({ children }: { children: React.ReactNode }) {
  const session = await getDiscordSession();
  if (!session?.id) redirect('/');

  return (
    <StandaloneShell title="Duty Guide" backHref="/dashboard">
      <div className="flex flex-col lg:flex-row items-start gap-6 px-6 mt-6 max-w-[1500px] mx-auto w-full">
        <DutyGuideSidebar />
        <div className="flex-1 min-w-0 w-full">{children}</div>
      </div>
    </StandaloneShell>
  );
}
