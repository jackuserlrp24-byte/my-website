import { NextResponse } from 'next/server';
import { clearSessionCookie, siteUrl } from '@/lib/discord-auth';

export const dynamic = 'force-dynamic';

// Clears the login cookie, then sends the person back to the login page.
// Linked with a plain <a> (not next/link) so the browser never prefetches it and logs people out by accident.
export async function GET(request: Request) {
  const home = process.env.NODE_ENV === 'production' ? siteUrl('/') : new URL('/', request.url);
  const res = NextResponse.redirect(home);
  res.headers.set('Cache-Control', 'no-store');
  clearSessionCookie(res);
  return res;
}

export const POST = GET;
