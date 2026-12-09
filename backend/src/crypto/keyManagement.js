import crypto from 'node:crypto';
import { AppError } from '../utils/AppError.js';

export const WRAP_FORMAT_VERSION = 'w1';
export const DEK_BYTES = 32;
export const KEK_BYTES = 32;
export const WRAP_SALT_BYTES = 32;
export const WRAP_TAG_BYTES = 16;
const ZERO_NONCE = Buffer.alloc(12, 0);
const KEK_VERSION_RE = /^v[1-9]\d*$/;
const HEX_64_RE = /^[0-9a-fA-F]{64}$/;

export function encodeLenPrefixed(value) {
  const buf = Buffer.from(String(value), 'utf8');
  if (buf.length > 0xffff) {
    throw new AppError('AAD component exceeds uint16 length.', 400, 'INVALID_AAD_COMPONENT');
  }
  const len = Buffer.alloc(2);
  len.writeUInt16BE(buf.length, 0);
  return Buffer.concat([len, buf]);
}

function buildWrapInfo({ userId, mediaId, kekVersion }) {
  return Buffer.concat([
    encodeLenPrefixed('cp-dek-wrap-v1'),
    encodeLenPrefixed(userId),
    encodeLenPrefixed(mediaId),
    encodeLenPrefixed(kekVersion),
  ]);
}

function buildWrapAad({ userId, mediaId, kekVersion }) {
  return Buffer.concat([
    encodeLenPrefixed('cp-dek-wrap-aad-v1'),
    encodeLenPrefixed(userId),
    encodeLenPrefixed(mediaId),
    encodeLenPrefixed(kekVersion),
  ]);
}

export function decodeKekMaterial(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new AppError('KEK configuration is missing.', 500, 'KEK_MISSING');
  }
  let buf;
  if (HEX_64_RE.test(trimmed)) {
    buf = Buffer.from(trimmed, 'hex');
  } else {
    buf = Buffer.from(trimmed, 'base64');
    // Verify canonical base64 round-trip to reject malformed characters
    if (buf.toString('base64').replace(/=+$/, '') !== trimmed.replace(/=+$/, '')) {
      throw new AppError('KEK encoding is malformed.', 500, 'KEK_MALFORMED');
    }
  }
  if (buf.length !== KEK_BYTES) {
    throw new AppError('KEK must decode to exactly 32 bytes.', 500, 'KEK_INVALID_LENGTH');
  }
  return buf;
}

export function getActiveKekVersion(envSource = process.env) {
  const version = String(envSource.MEDIA_KEK_VERSION || '').trim();
  if (!KEK_VERSION_RE.test(version)) {
    throw new AppError('Invalid or missing MEDIA_KEK_VERSION.', 500, 'KEK_VERSION_INVALID');
  }
  return version;
}

export function loadKekForVersion(version, envSource = process.env) {
  const ver = String(version || '').trim();
  if (!KEK_VERSION_RE.test(ver)) {
    throw new AppError('Invalid KEK version.', 500, 'KEK_VERSION_INVALID');
  }
  const envName = `MEDIA_KEK_${ver.toUpperCase()}`;
  const raw = envSource[envName];
  if (!raw || !String(raw).trim()) {
    throw new AppError(`Missing KEK for version ${ver}.`, 500, 'KEK_MISSING');
  }
  return decodeKekMaterial(raw);
}

export function generateDek() {
  return crypto.randomBytes(DEK_BYTES);
}

export function deriveWrappingKey({ kek, salt, userId, mediaId, kekVersion }) {
  if (!Buffer.isBuffer(kek) || kek.length !== KEK_BYTES) {
    throw new AppError('Invalid KEK buffer.', 500, 'KEK_INVALID_LENGTH');
  }
  if (!Buffer.isBuffer(salt) || salt.length !== WRAP_SALT_BYTES) {
    throw new AppError('Invalid wrapping salt.', 400, 'INVALID_WRAP_SALT');
  }
  const info = buildWrapInfo({ userId, mediaId, kekVersion });
  return Buffer.from(crypto.hkdfSync('sha256', kek, salt, info, DEK_BYTES));
}

export function wrapDek({ dek, userId, mediaId, kekVersion, envSource = process.env }) {
  if (!Buffer.isBuffer(dek) || dek.length !== DEK_BYTES) {
    throw new AppError('DEK must be 32 bytes.', 400, 'INVALID_DEK');
  }
  if (!userId || !mediaId) {
    throw new AppError('userId and mediaId are required for DEK wrapping.', 400, 'INVALID_WRAP_CONTEXT');
  }

  const activeVersion = kekVersion || getActiveKekVersion(envSource);
  const kek = loadKekForVersion(activeVersion, envSource);
  const salt = crypto.randomBytes(WRAP_SALT_BYTES);
  const wrappingKey = deriveWrappingKey({ kek, salt, userId, mediaId, kekVersion: activeVersion });
  const aad = buildWrapAad({ userId, mediaId, kekVersion: activeVersion });

  try {
    const cipher = crypto.createCipheriv('aes-256-gcm', wrappingKey, ZERO_NONCE);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(dek), cipher.final()]);
    const tag = cipher.getAuthTag();

    return {
      kekVersion: activeVersion,
      wrappedDek: `${WRAP_FORMAT_VERSION}:${salt.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`,
    };
  } finally {
    kek.fill(0);
    wrappingKey.fill(0);
  }
}

export function unwrapDek({ wrappedDek, userId, mediaId, kekVersion, envSource = process.env }) {
  if (!wrappedDek || typeof wrappedDek !== 'string') {
    throw new AppError('Wrapped DEK is required.', 400, 'INVALID_WRAPPED_DEK');
  }
  if (!userId || !mediaId || !kekVersion) {
    throw new AppError('userId, mediaId, and kekVersion are required.', 400, 'INVALID_WRAP_CONTEXT');
  }

  const parts = wrappedDek.split(':');
  if (parts.length !== 4) {
    throw new AppError('Malformed wrapped DEK format.', 400, 'INVALID_WRAPPED_DEK');
  }
  const [formatVersion, saltB64, tagB64, ctB64] = parts;
  if (formatVersion !== WRAP_FORMAT_VERSION) {
    throw new AppError(`Unsupported wrapping format: ${formatVersion}`, 400, 'UNSUPPORTED_WRAP_FORMAT');
  }

  const salt = Buffer.from(saltB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(ctB64, 'base64');
  if (salt.length !== WRAP_SALT_BYTES || tag.length !== WRAP_TAG_BYTES || ciphertext.length !== DEK_BYTES) {
    throw new AppError('Invalid wrapped DEK component lengths.', 400, 'INVALID_WRAPPED_DEK');
  }

  const kek = loadKekForVersion(kekVersion, envSource);
  const wrappingKey = deriveWrappingKey({ kek, salt, userId, mediaId, kekVersion });
  const aad = buildWrapAad({ userId, mediaId, kekVersion });

  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', wrappingKey, ZERO_NONCE);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new AppError('Failed to authenticate wrapped DEK.', 403, 'DEK_UNWRAP_FAILED');
  } finally {
    kek.fill(0);
    wrappingKey.fill(0);
  }
}
