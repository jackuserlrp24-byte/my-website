import { NextResponse } from 'next/server';
import { clearSessionCookie } from '@/lib/discord-auth';

export const dynamic = 'force-dynamic';

// Clears the login cookie, then sends the person back to the login page.
// Linked with a plain <a> (not next/link) so the browser never prefetches it and logs people out by accident.
// The redirect is relative ("/") so it always stays on the host the person is actually using
// (a hard-coded production address made the page fail to load on any other domain).
export async function GET() {
  const res = new NextResponse(null, { status: 303, headers: { Location: '/', 'Cache-Control': 'no-store' } });
  try {
    clearSessionCookie(res);
  } catch (err) {
    console.error('logout: could not clear cookie', err);
  }
  return res;
}

export const POST = GET;
