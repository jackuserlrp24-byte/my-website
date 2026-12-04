import { redirect } from 'next/navigation';

// The Command page has been removed.
export default function Page() {
  redirect('/dashboard');
}
