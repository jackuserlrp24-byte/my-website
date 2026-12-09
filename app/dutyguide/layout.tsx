import { redirect } from 'next/navigation';
import StandaloneShell from '@/app/components/StandaloneShell';
import { getDiscordSession } from '@/lib/discord-session';

export const dynamic = 'force-dynamic';

export default async function Layout({ children }: { children: React.ReactNode }) {
  const session = await getDiscordSession();
  if (!session?.id) redirect('/');

  return (
    <StandaloneShell title="Duty Guide" backHref="/dashboard">
      {children}
    </StandaloneShell>
  );
}
