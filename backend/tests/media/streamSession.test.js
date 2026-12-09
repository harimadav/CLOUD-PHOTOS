import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getStreamCookieName,
  issueStreamSessionToken,
  verifyStreamSessionToken,
  parseCookies,
} from '../../src/services/streamSessionService.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const MEDIA_1 = '33333333-3333-4333-8333-333333333333';
const MEDIA_2 = '44444444-4444-4444-8444-444444444444';

test('stream session token issuance, verification, and cross-media isolation', () => {
  const { token, expiresAt } = issueStreamSessionToken({ userId: USER_A, mediaId: MEDIA_1, ttlSeconds: 60 });
  assert.ok(expiresAt);

  const verified = verifyStreamSessionToken({ token, expectedMediaId: MEDIA_1 });
  assert.equal(verified.userId, USER_A);
  assert.equal(verified.mediaId, MEDIA_1);

  // Cross-media rejection
  assert.throws(
    () => verifyStreamSessionToken({ token, expectedMediaId: MEDIA_2 }),
    /Stream session media mismatch/
  );
});

test('stream session rejects invalid signature, missing token, and expired token', () => {
  const { token } = issueStreamSessionToken({ userId: USER_A, mediaId: MEDIA_1, ttlSeconds: 60 });
  const [payload, sig] = token.split('.');
  const badSig = `${sig.slice(0, -2)}AA`;

  assert.throws(
    () => verifyStreamSessionToken({ token: `${payload}.${badSig}`, expectedMediaId: MEDIA_1 }),
    /Invalid stream session signature/
  );
  // Modified payload with original signature
  const tamperedPayload = Buffer.from(
    JSON.stringify({ uid: 'attacker', mid: MEDIA_1, exp: Math.floor(Date.now() / 1000) + 600 })
  ).toString('base64url');
  assert.throws(
    () => verifyStreamSessionToken({ token: `${tamperedPayload}.${sig}`, expectedMediaId: MEDIA_1 }),
    /Invalid stream session signature/
  );
  assert.throws(
    () => verifyStreamSessionToken({ token: '', expectedMediaId: MEDIA_1 }),
    /Missing or malformed stream session/
  );

  const expired = issueStreamSessionToken({ userId: USER_A, mediaId: MEDIA_1, ttlSeconds: -1 });
  assert.throws(
    () => verifyStreamSessionToken({ token: expired.token, expectedMediaId: MEDIA_1 }),
    /Stream session expired/
  );
});

test('multiple simultaneous video sessions use distinct non-colliding cookie names', () => {
  const c1 = getStreamCookieName(MEDIA_1);
  const c2 = getStreamCookieName(MEDIA_2);
  assert.notEqual(c1, c2);

  const { token: t1 } = issueStreamSessionToken({ userId: USER_A, mediaId: MEDIA_1 });
  const { token: t2 } = issueStreamSessionToken({ userId: USER_A, mediaId: MEDIA_2 });

  const parsed = parseCookies(`${c1}=${encodeURIComponent(t1)}; ${c2}=${encodeURIComponent(t2)}`);
  assert.equal(verifyStreamSessionToken({ token: parsed[c1], expectedMediaId: MEDIA_1 }).mediaId, MEDIA_1);
  assert.equal(verifyStreamSessionToken({ token: parsed[c2], expectedMediaId: MEDIA_2 }).mediaId, MEDIA_2);
});
