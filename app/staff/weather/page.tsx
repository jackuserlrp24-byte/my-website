import { redirect } from 'next/navigation';
import { getPortalUser } from '@/lib/portal';
import WeatherControl from './WeatherControl';

export const dynamic = 'force-dynamic';

export default async function StaffWeatherPage() {
  const user = await getPortalUser();
  if (!user) redirect('/');
  if (!user.canStaff) redirect('/dashboard');
  if (user.limited) redirect('/staff');
  return <WeatherControl />;
}
