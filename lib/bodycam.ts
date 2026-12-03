import { supabaseAdmin } from '@/lib/portal';

export const BODYCAM_BUCKET = 'bodycam';
export const MAX_SEGMENT_BYTES = 4_000_000; // stays under the serverless request body limit
export const MAX_SEGMENTS = 40;
const RETENTION_DAYS = Number(process.env.BODYCAM_RETENTION_DAYS || 14);

/** The FiveM game server may be called from a NUI page (origin nui://...), so the upload routes allow any origin; auth is the signed token. */
export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

const secret = () => process.env.BODYCAM_API_SECRET || '';

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

async function computeHmac(payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return Array.from(new Uint8Array(signature))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Server-to-server check: the FiveM server sends the shared secret. */
export async function serverAuthorised(req: Request): Promise<boolean> {
  const s = secret();
  const given = req.headers.get('x-bodycam-secret') || '';
  return !!s && constantTimeEquals(given, s);
}

/** Short-lived upload token for ONE incident (given to the officer's NUI). */
export async function signUploadToken(incidentId: string, ttlMs = 15 * 60_000): Promise<string> {
  const payload = `${incidentId}.${Date.now() + ttlMs}`;
  const sig = await computeHmac(payload);
  return `${payload}.${sig}`;
}

export async function verifyUploadToken(req: Request, incidentId: string): Promise<boolean> {
  if (!secret()) return false;
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const [id, exp, sig] = token.split('.');
  if (!id || !exp || !sig || id !== incidentId) return false;
  const expectedSig = await computeHmac(`${id}.${exp}`);
  if (!constantTimeEquals(sig, expectedSig)) return false;
  return Number(exp) > Date.now();
}

export const segmentPath = (incidentId: string, seq: number) => `${incidentId}/${String(seq).padStart(3, '0')}.webm`;

export const clip = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** Deletes footage older than the retention period (default 14 days). A few at a time, never throws. */
export async function purgeOldBodycam() {
  try {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 86400_000).toISOString();
    const { data } = await supabaseAdmin.from('bodycam_incidents').select('id, segments').lt('created_at', cutoff).limit(10);
    for (const row of data ?? []) {
      const paths = ((row.segments ?? []) as { path: string }[]).map((s) => s.path);
      if (paths.length) await supabaseAdmin.storage.from(BODYCAM_BUCKET).remove(paths);
      await supabaseAdmin.from('bodycam_incidents').delete().eq('id', row.id);
    }
  } catch (err) {
    console.error('Bodycam purge failed:', err);
  }
}