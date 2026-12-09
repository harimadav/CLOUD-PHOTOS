import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

export const STREAM_SESSION_TTL_SECONDS = 900; // 15 minutes
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getSigningKey() {
  const customSecret = process.env.STREAM_SESSION_SECRET;
  if (customSecret !== undefined && String(customSecret).trim().length > 0 && String(customSecret).trim().length < 16) {
    throw new AppError('STREAM_SESSION_SECRET must be at least 16 characters.', 500, 'INVALID_STREAM_SECRET');
  }
  const base = (customSecret && String(customSecret).trim()) || env.supabaseServiceRoleKey;
  return Buffer.from(
    crypto.hkdfSync('sha256', Buffer.from(base, 'utf8'), Buffer.alloc(0), Buffer.from('cp-stream-session-v1'), 32)
  );
}

export function getStreamCookieName(mediaId) {
  return `cp_stream_${String(mediaId).replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

export function issueStreamSessionToken({ userId, mediaId, ttlSeconds = STREAM_SESSION_TTL_SECONDS }) {
  if (!userId || !UUID_RE.test(String(mediaId || ''))) {
    throw new AppError('Invalid stream session parameters.', 400, 'INVALID_STREAM_SESSION_PARAMS');
  }
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, mid: mediaId, exp, jti: crypto.randomUUID() })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningKey()).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt: new Date(exp * 1000).toISOString() };
}

export function verifyStreamSessionToken({ token, expectedMediaId }) {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    throw new AppError('Missing or malformed stream session.', 401, 'UNAUTHORIZED');
  }
  const [payloadB64, sigB64] = token.split('.');
  if (!payloadB64 || !sigB64) {
    throw new AppError('Malformed stream session.', 401, 'UNAUTHORIZED');
  }

  const expectedSig = crypto.createHmac('sha256', getSigningKey()).update(payloadB64).digest('base64url');
  const a = Buffer.from(sigB64);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AppError('Invalid stream session signature.', 401, 'UNAUTHORIZED');
  }

  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw new AppError('Invalid stream session payload.', 401, 'UNAUTHORIZED');
  }

  if (!parsed?.uid || !parsed?.mid || !parsed?.exp) {
    throw new AppError('Incomplete stream session.', 401, 'UNAUTHORIZED');
  }
  if (parsed.mid !== expectedMediaId) {
    throw new AppError('Stream session media mismatch.', 403, 'FORBIDDEN');
  }
  if (Math.floor(Date.now() / 1000) >= Number(parsed.exp)) {
    throw new AppError('Stream session expired.', 401, 'STREAM_SESSION_EXPIRED');
  }

  return { userId: parsed.uid, mediaId: parsed.mid, exp: parsed.exp };
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}
