/**
 * Signed session tokens using Web Crypto API.
 *
 * The session used to be plain JSON in a cookie, so anyone could edit it in their browser and
 * pretend to be another Discord user. Now the payload is signed with HMAC-SHA256: any edit
 * invalidates the signature and the cookie is rejected.
 */
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

function getSecret(): string {
  const secret = process.env.SESSION_SECRET || process.env.DISCORD_CLIENT_SECRET;
  if (!secret) throw new Error('SESSION_SECRET is not set (and no DISCORD_CLIENT_SECRET fallback available)');
  if (!process.env.SESSION_SECRET) {
    console.warn('SESSION_SECRET is not set – falling back to DISCORD_CLIENT_SECRET. Please add a dedicated SESSION_SECRET.');
  }
  return secret;
}

function base64UrlEncode(str: string): string {
  return btoa(str).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(str: string): string {
  let output = str.replace(/-/g, '+').replace(/_/g, '/');
  while (output.length % 4) {
    output += '=';
  }
  return atob(output);
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

async function sign(body: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(getSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  const bytes = new Uint8Array(signature);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return base64UrlEncode(binary);
}

export async function signSession(payload: object): Promise<string> {
  const jsonStr = JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE });
  const body = base64UrlEncode(jsonStr);
  const sig = await sign(body);
  return `${body}.${sig}`;
}

/** Returns the payload if the signature is valid and the token has not expired, otherwise null. Never throws. */
export async function verifySession<T = DiscordSessionUser>(token: string | undefined | null): Promise<T | null> {
  if (!token) return null;
  try {
    const dot = token.indexOf('.');
    if (dot < 1) return null;
    const body = token.slice(0, dot);
    const givenSig = token.slice(dot + 1);
    const expectedSig = await sign(body);

    if (!constantTimeEquals(givenSig, expectedSig)) return null;

    const payload = JSON.parse(base64UrlDecode(body));
    if (!payload || typeof payload !== 'object') return null;
    if (typeof payload.exp !== 'number' || payload.exp < Date.now() / 1000) return null;
    if (typeof payload.id !== 'string' || !payload.id) return null;
    return payload as T;
  } catch {
    return null;
  }
}