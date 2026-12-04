import { redirect } from 'next/navigation';

// The Command pages have been removed.
export default function Page() {
  redirect('/dashboard');
}
