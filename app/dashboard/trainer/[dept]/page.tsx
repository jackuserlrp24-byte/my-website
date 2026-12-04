import { redirect } from 'next/navigation';

export default async function Page({ params }: { params: Promise<{ dept: string }> }) {
  const { dept } = await params;
  redirect(`/trainer/${encodeURIComponent(dept)}`);
}
