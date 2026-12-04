import { redirect } from 'next/navigation';

// The trainer panel now lives on its own page at /trainer.
export default function Page() {
  redirect('/trainer');
}
