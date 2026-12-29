import crypto from 'crypto';

/**
 * Short-lived links to a stored document, served by the Worker from R2.
 *
 * The link is the credential, exactly as the presigned S3 link it replaces was:
 * it names one object, expires in minutes, and is minted only for the agent
 * that has just claimed the job.
 */
export const DOCUMENT_PATH = '/api/documents/';

function sign(payload: string): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) throw new Error('JWT_SECRET is not configured.');
  // Prefixed so this signature can never be replayed as another kind of token.
  return crypto.createHmac('sha256', secret).update(`document-link:${payload}`).digest();
}

export function createDocumentLink(key: string, ttlSeconds: number, now = Date.now()): string {
  const base = (process.env.API_BASE_URL || '').replace(/\/+$/, '');
  if (!base) throw new Error('API_BASE_URL is not configured, so no document link can be made.');
  const payload = Buffer.from(JSON.stringify({ k: key, e: now + ttlSeconds * 1000 })).toString('base64url');
  return `${base}${DOCUMENT_PATH}${payload}.${sign(payload).toString('base64url')}`;
}

/** The object key a link grants, or null if it is forged, malformed or expired. */
export function readDocumentToken(token: string, now = Date.now()): string | null {
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) return null;

  const expected = sign(payload);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;

  try {
    const { k, e } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof k === 'string' && typeof e === 'number' && e > now ? k : null;
  } catch {
    return null;
  }
}
