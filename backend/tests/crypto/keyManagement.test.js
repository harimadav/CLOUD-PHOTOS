import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  generateDek,
  wrapDek,
  unwrapDek,
  loadKekForVersion,
  getActiveKekVersion,
} from '../../src/crypto/keyManagement.js';

const TEST_KEK_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_KEK_V2 = Buffer.alloc(32, 0xaa).toString('base64');
const TEST_ENV = {
  MEDIA_KEK_VERSION: 'v1',
  MEDIA_KEK_V1: TEST_KEK_V1,
  MEDIA_KEK_V2: TEST_KEK_V2,
};

test('generateDek returns 32 random bytes and produces distinct DEKs', () => {
  const dek1 = generateDek();
  const dek2 = generateDek();
  assert.equal(Buffer.isBuffer(dek1), true);
  assert.equal(dek1.length, 32);
  assert.equal(dek2.length, 32);
  assert.equal(dek1.equals(dek2), false);
});

test('KEK loading validates version, encoding, and 32-byte length, and fails safely when missing', () => {
  assert.equal(getActiveKekVersion(TEST_ENV), 'v1');
  assert.equal(loadKekForVersion('v1', TEST_ENV).length, 32);
  assert.equal(loadKekForVersion('v2', TEST_ENV).length, 32);

  assert.throws(() => getActiveKekVersion({}), /KEK_VERSION_INVALID|Invalid or missing/);
  assert.throws(() => loadKekForVersion('v1', {}), /Missing KEK/);
  assert.throws(() => loadKekForVersion('v1', { MEDIA_KEK_V1: 'short' }), /malformed|32 bytes/i);
  assert.throws(() => loadKekForVersion('v1', { MEDIA_KEK_V1: '!!!not-base64!!!' }), /malformed/i);
});

test('wrapDek and unwrapDek round-trip with versioned KEKs and fresh random salts', () => {
  const dek = generateDek();
  const ctx = { userId: 'user-1', mediaId: 'media-1', envSource: TEST_ENV };

  const w1 = wrapDek({ dek, ...ctx });
  const w2 = wrapDek({ dek, ...ctx });

  assert.equal(w1.kekVersion, 'v1');
  assert.ok(w1.wrappedDek.startsWith('w1:'));
  // Fresh salt on every wrap (including retries)
  assert.notEqual(w1.wrappedDek.split(':')[1], w2.wrappedDek.split(':')[1]);
  assert.notEqual(w1.wrappedDek, w2.wrappedDek);

  const unwrapped = unwrapDek({ wrappedDek: w1.wrappedDek, kekVersion: 'v1', ...ctx });
  assert.equal(unwrapped.equals(dek), true);

  // Older KEK v1 remains readable when active version is v2
  const envV2Active = { ...TEST_ENV, MEDIA_KEK_VERSION: 'v2' };
  const unwrappedOld = unwrapDek({ wrappedDek: w1.wrappedDek, kekVersion: 'v1', userId: 'user-1', mediaId: 'media-1', envSource: envV2Active });
  assert.equal(unwrappedOld.equals(dek), true);
});

test('unwrapDek rejects wrong KEK, userId, mediaId, kekVersion, tampered parts, and malformed formats', () => {
  const dek = generateDek();
  const { wrappedDek } = wrapDek({ dek, userId: 'user-1', mediaId: 'media-1', envSource: TEST_ENV });

  // Wrong KEK
  assert.throws(
    () => unwrapDek({ wrappedDek, userId: 'user-1', mediaId: 'media-1', kekVersion: 'v2', envSource: TEST_ENV }),
    /Failed to authenticate wrapped DEK/
  );
  // Wrong userId
  assert.throws(
    () => unwrapDek({ wrappedDek, userId: 'user-2', mediaId: 'media-1', kekVersion: 'v1', envSource: TEST_ENV }),
    /Failed to authenticate wrapped DEK/
  );
  // Wrong mediaId
  assert.throws(
    () => unwrapDek({ wrappedDek, userId: 'user-1', mediaId: 'media-2', kekVersion: 'v1', envSource: TEST_ENV }),
    /Failed to authenticate wrapped DEK/
  );
  // Wrong kekVersion
  assert.throws(
    () => unwrapDek({ wrappedDek, userId: 'user-1', mediaId: 'media-1', kekVersion: 'v99', envSource: TEST_ENV }),
    /Missing KEK/
  );

  // Tampered salt, tag, ciphertext
  const [ver, saltB64, tagB64, ctB64] = wrappedDek.split(':');
  const flipByte = (b64) => {
    const b = Buffer.from(b64, 'base64');
    b[0] ^= 0xff;
    return b.toString('base64');
  };

  assert.throws(
    () => unwrapDek({ wrappedDek: `${ver}:${flipByte(saltB64)}:${tagB64}:${ctB64}`, userId: 'user-1', mediaId: 'media-1', kekVersion: 'v1', envSource: TEST_ENV }),
    /Failed to authenticate wrapped DEK/
  );
  assert.throws(
    () => unwrapDek({ wrappedDek: `${ver}:${saltB64}:${flipByte(tagB64)}:${ctB64}`, userId: 'user-1', mediaId: 'media-1', kekVersion: 'v1', envSource: TEST_ENV }),
    /Failed to authenticate wrapped DEK/
  );
  assert.throws(
    () => unwrapDek({ wrappedDek: `${ver}:${saltB64}:${tagB64}:${flipByte(ctB64)}`, userId: 'user-1', mediaId: 'media-1', kekVersion: 'v1', envSource: TEST_ENV }),
    /Failed to authenticate wrapped DEK/
  );

  // Malformed & unsupported version
  assert.throws(
    () => unwrapDek({ wrappedDek: 'bad-format', userId: 'user-1', mediaId: 'media-1', kekVersion: 'v1', envSource: TEST_ENV }),
    /Malformed wrapped DEK/
  );
  assert.throws(
    () => unwrapDek({ wrappedDek: `w2:${saltB64}:${tagB64}:${ctB64}`, userId: 'user-1', mediaId: 'media-1', kekVersion: 'v1', envSource: TEST_ENV }),
    /Unsupported wrapping format/
  );
});

test('error messages never leak KEK or DEK material', () => {
  const dek = crypto.randomBytes(32);
  const { wrappedDek } = wrapDek({ dek, userId: 'u1', mediaId: 'm1', envSource: TEST_ENV });
  try {
    unwrapDek({ wrappedDek, userId: 'u2', mediaId: 'm1', kekVersion: 'v1', envSource: TEST_ENV });
    assert.fail('Expected error');
  } catch (err) {
    assert.equal(err.message.includes(TEST_KEK_V1), false);
    assert.equal(err.message.includes(dek.toString('hex')), false);
  }
});
