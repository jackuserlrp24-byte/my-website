import { redirect } from 'next/navigation';
import { getDiscordSession } from '@/lib/discord-session';
import HomeClient from './HomeClient';

export const dynamic = 'force-dynamic';

// Already logged in (valid session cookie)? Skip the login page and go straight to the dashboard.
// Logging out clears the cookie and lands here, so the login page shows again.
export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (!error) {
    const session = await getDiscordSession();
    if (session?.id) redirect('/dashboard');
  }
  return <HomeClient />;
}
