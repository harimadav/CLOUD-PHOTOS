import crypto from 'node:crypto';
import { AppError } from '../utils/AppError.js';
import { encodeLenPrefixed, DEK_BYTES } from './keyManagement.js';

export const CPENC1_MAGIC = Buffer.from('CPENC1', 'ascii');
export const CPENC1_VERSION = 1;
export const CPENC1_HEADER_SIZE = 64;
export const CPENC1_BLOCK_SIZE = 512 * 1024; // 524,288 bytes
export const CPENC1_TAG_BYTES = 16;
export const CPENC1_NONCE_PREFIX_BYTES = 8;
export const CPENC1_MAX_PLAINTEXT_BYTES = 1900 * 1024 * 1024; // 1,900 MiB
export const CPENC1_MAX_BLOCKS = 4096; // 0 <= i <= 4095; 0xFFFFFFFF reserved for manifest
export const CPENC1_ENC_BLOCK_SIZE = CPENC1_BLOCK_SIZE + CPENC1_TAG_BYTES; // 524,304 bytes
const MANIFEST_NONCE_SUFFIX = 0xffffffff;

function assertValidContext(dek, userId, mediaId) {
  if (!Buffer.isBuffer(dek) || dek.length !== DEK_BYTES) {
    throw new AppError('DEK must be 32 bytes.', 400, 'INVALID_DEK');
  }
  if (!userId || typeof userId !== 'string' || !mediaId || typeof mediaId !== 'string') {
    throw new AppError('userId and mediaId are required.', 400, 'INVALID_ENCRYPTION_CONTEXT');
  }
}

export function buildManifestNonce(noncePrefix) {
  if (!Buffer.isBuffer(noncePrefix) || noncePrefix.length !== CPENC1_NONCE_PREFIX_BYTES) {
    throw new AppError('Invalid noncePrefix length.', 400, 'INVALID_NONCE_PREFIX');
  }
  const suffix = Buffer.alloc(4);
  suffix.writeUInt32BE(MANIFEST_NONCE_SUFFIX, 0);
  return Buffer.concat([noncePrefix, suffix]);
}

export function buildBlockNonce(noncePrefix, blockIndex) {
  if (!Buffer.isBuffer(noncePrefix) || noncePrefix.length !== CPENC1_NONCE_PREFIX_BYTES) {
    throw new AppError('Invalid noncePrefix length.', 400, 'INVALID_NONCE_PREFIX');
  }
  if (!Number.isInteger(blockIndex) || blockIndex < 0 || blockIndex >= CPENC1_MAX_BLOCKS) {
    throw new AppError('Invalid blockIndex.', 400, 'INVALID_BLOCK_INDEX');
  }
  const suffix = Buffer.alloc(4);
  suffix.writeUInt32BE(blockIndex, 0);
  return Buffer.concat([noncePrefix, suffix]);
}

export function buildManifestAad({ userId, mediaId, headerPrefix }) {
  if (!Buffer.isBuffer(headerPrefix) || headerPrefix.length !== 47) {
    throw new AppError('Invalid header prefix for manifest AAD.', 400, 'INVALID_HEADER');
  }
  return Buffer.concat([
    encodeLenPrefixed('CPENC1-MANIFEST'),
    encodeLenPrefixed(userId),
    encodeLenPrefixed(mediaId),
    headerPrefix,
  ]);
}

export function buildBlockAad({ userId, mediaId, formatVersion, blockIndex, plainLen, plaintextSize }) {
  const fixed = Buffer.alloc(17);
  fixed.writeUInt8(formatVersion, 0);
  fixed.writeUInt32BE(blockIndex, 1);
  fixed.writeUInt32BE(plainLen, 5);
  fixed.writeBigUInt64BE(BigInt(plaintextSize), 9);

  return Buffer.concat([
    encodeLenPrefixed('CPENC1-BLOCK'),
    encodeLenPrefixed(userId),
    encodeLenPrefixed(mediaId),
    fixed,
  ]);
}

export function getPlainBlockLength(plaintextSize, blockIndex, blockSize = CPENC1_BLOCK_SIZE) {
  const totalBlocks = Math.ceil(plaintextSize / blockSize);
  if (!Number.isInteger(blockIndex) || blockIndex < 0 || blockIndex >= totalBlocks) {
    throw new AppError('Block index out of range.', 400, 'INVALID_BLOCK_INDEX');
  }
  if (blockIndex === totalBlocks - 1) {
    return plaintextSize - blockIndex * blockSize;
  }
  return blockSize;
}

export function getEncryptedBlockOffset(blockIndex, blockSize = CPENC1_BLOCK_SIZE) {
  if (!Number.isInteger(blockIndex) || blockIndex < 0 || blockIndex >= CPENC1_MAX_BLOCKS) {
    throw new AppError('Invalid blockIndex.', 400, 'INVALID_BLOCK_INDEX');
  }
  return CPENC1_HEADER_SIZE + blockIndex * (blockSize + CPENC1_TAG_BYTES);
}

export function getEncryptedBlockLength(plaintextSize, blockIndex, blockSize = CPENC1_BLOCK_SIZE) {
  return getPlainBlockLength(plaintextSize, blockIndex, blockSize) + CPENC1_TAG_BYTES;
}

export function parseAndValidateHeader(headerBuf) {
  if (!Buffer.isBuffer(headerBuf) || headerBuf.length !== CPENC1_HEADER_SIZE) {
    throw new AppError('Invalid CPENC1 header size.', 400, 'INVALID_HEADER');
  }
  if (!headerBuf.subarray(0, 6).equals(CPENC1_MAGIC)) {
    throw new AppError('Invalid CPENC1 magic.', 400, 'INVALID_MAGIC');
  }
  const formatVersion = headerBuf.readUInt8(6);
  if (formatVersion !== CPENC1_VERSION) {
    throw new AppError(`Unsupported CPENC1 format version: ${formatVersion}`, 400, 'UNSUPPORTED_ENC_VERSION');
  }
  const blockSize = headerBuf.readUInt32BE(7);
  if (blockSize !== CPENC1_BLOCK_SIZE) {
    throw new AppError('Invalid CPENC1 block size.', 400, 'INVALID_BLOCK_SIZE');
  }
  const plaintextSizeBig = headerBuf.readBigUInt64BE(11);
  if (plaintextSizeBig <= 0n || plaintextSizeBig > BigInt(CPENC1_MAX_PLAINTEXT_BYTES)) {
    throw new AppError('Plaintext size out of allowed bounds.', 400, 'INVALID_PLAINTEXT_SIZE');
  }
  const plaintextSize = Number(plaintextSizeBig);
  const totalBlocks = headerBuf.readUInt32BE(19);
  const expectedBlocks = Math.ceil(plaintextSize / blockSize);
  if (totalBlocks !== expectedBlocks || totalBlocks > CPENC1_MAX_BLOCKS) {
    throw new AppError('Invalid CPENC1 total block count.', 400, 'INVALID_BLOCK_COUNT');
  }
  const noncePrefix = headerBuf.subarray(23, 31);
  const reserved = headerBuf.subarray(31, 47);
  if (!reserved.every((b) => b === 0)) {
    throw new AppError('Non-zero reserved header bytes.', 400, 'INVALID_HEADER');
  }
  const manifestTag = headerBuf.subarray(47, 63);
  const headerPad = headerBuf.readUInt8(63);
  if (headerPad !== 0) {
    throw new AppError('Non-zero header padding byte.', 400, 'INVALID_HEADER');
  }

  return {
    formatVersion,
    blockSize,
    plaintextSize,
    totalBlocks,
    noncePrefix,
    headerPrefix: headerBuf.subarray(0, 47),
    manifestTag,
  };
}

export function verifyManifest({ headerBuf, dek, userId, mediaId }) {
  assertValidContext(dek, userId, mediaId);
  const parsed = parseAndValidateHeader(headerBuf);
  const nonce = buildManifestNonce(parsed.noncePrefix);
  const aad = buildManifestAad({ userId, mediaId, headerPrefix: parsed.headerPrefix });

  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', dek, nonce);
    decipher.setAAD(aad);
    decipher.setAuthTag(parsed.manifestTag);
    decipher.final();
    return parsed;
  } catch {
    throw new AppError('Manifest authentication failed.', 403, 'MANIFEST_AUTH_FAILED');
  }
}

export function encryptBlock({ dek, userId, mediaId, noncePrefix, blockIndex, plaintextBlock, plaintextSize, formatVersion = CPENC1_VERSION }) {
  assertValidContext(dek, userId, mediaId);
  if (!Buffer.isBuffer(plaintextBlock) || plaintextBlock.length === 0 || plaintextBlock.length > CPENC1_BLOCK_SIZE) {
    throw new AppError('Invalid plaintext block length.', 400, 'INVALID_BLOCK_LENGTH');
  }
  const nonce = buildBlockNonce(noncePrefix, blockIndex);
  const aad = buildBlockAad({
    userId,
    mediaId,
    formatVersion,
    blockIndex,
    plainLen: plaintextBlock.length,
    plaintextSize,
  });

  const cipher = crypto.createCipheriv('aes-256-gcm', dek, nonce);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(plaintextBlock), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([ciphertext, tag]);
}

export function decryptBlock({ dek, userId, mediaId, noncePrefix, blockIndex, encryptedBlock, plaintextSize, formatVersion = CPENC1_VERSION }) {
  assertValidContext(dek, userId, mediaId);
  if (!Buffer.isBuffer(encryptedBlock) || encryptedBlock.length <= CPENC1_TAG_BYTES) {
    throw new AppError('Invalid encrypted block.', 400, 'INVALID_ENCRYPTED_BLOCK');
  }
  const expectedPlainLen = getPlainBlockLength(plaintextSize, blockIndex);
  if (encryptedBlock.length !== expectedPlainLen + CPENC1_TAG_BYTES) {
    throw new AppError('Encrypted block length mismatch.', 400, 'INVALID_ENCRYPTED_BLOCK');
  }

  const ciphertext = encryptedBlock.subarray(0, expectedPlainLen);
  const tag = encryptedBlock.subarray(expectedPlainLen);
  const nonce = buildBlockNonce(noncePrefix, blockIndex);
  const aad = buildBlockAad({
    userId,
    mediaId,
    formatVersion,
    blockIndex,
    plainLen: expectedPlainLen,
    plaintextSize,
  });

  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', dek, nonce);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new AppError(`Block ${blockIndex} authentication failed.`, 403, 'BLOCK_AUTH_FAILED');
  }
}

export function encryptBuffer({ plaintext, dek, userId, mediaId }) {
  assertValidContext(dek, userId, mediaId);
  if (!Buffer.isBuffer(plaintext) || plaintext.length === 0) {
    throw new AppError('Plaintext buffer must be non-empty.', 400, 'EMPTY_PLAINTEXT');
  }
  if (plaintext.length > CPENC1_MAX_PLAINTEXT_BYTES) {
    throw new AppError('Plaintext exceeds maximum encrypted file size.', 413, 'FILE_TOO_LARGE');
  }

  const plaintextSize = plaintext.length;
  const totalBlocks = Math.ceil(plaintextSize / CPENC1_BLOCK_SIZE);
  if (totalBlocks > CPENC1_MAX_BLOCKS) {
    throw new AppError('File exceeds maximum permitted block count.', 413, 'BLOCK_COUNT_EXCEEDED');
  }

  const noncePrefix = crypto.randomBytes(CPENC1_NONCE_PREFIX_BYTES);
  const header = Buffer.alloc(CPENC1_HEADER_SIZE, 0);
  CPENC1_MAGIC.copy(header, 0);
  header.writeUInt8(CPENC1_VERSION, 6);
  header.writeUInt32BE(CPENC1_BLOCK_SIZE, 7);
  header.writeBigUInt64BE(BigInt(plaintextSize), 11);
  header.writeUInt32BE(totalBlocks, 19);
  noncePrefix.copy(header, 23);

  const manifestNonce = buildManifestNonce(noncePrefix);
  const manifestAad = buildManifestAad({ userId, mediaId, headerPrefix: header.subarray(0, 47) });
  const mCipher = crypto.createCipheriv('aes-256-gcm', dek, manifestNonce);
  mCipher.setAAD(manifestAad);
  mCipher.final();
  mCipher.getAuthTag().copy(header, 47);

  const parts = [header];
  for (let i = 0; i < totalBlocks; i += 1) {
    const start = i * CPENC1_BLOCK_SIZE;
    const end = Math.min(start + CPENC1_BLOCK_SIZE, plaintextSize);
    parts.push(
      encryptBlock({
        dek,
        userId,
        mediaId,
        noncePrefix,
        blockIndex: i,
        plaintextBlock: plaintext.subarray(start, end),
        plaintextSize,
      })
    );
  }
  return Buffer.concat(parts);
}

export function decryptBuffer({ encrypted, dek, userId, mediaId }) {
  if (!Buffer.isBuffer(encrypted) || encrypted.length < CPENC1_HEADER_SIZE) {
    throw new AppError('Encrypted buffer is too small.', 400, 'INVALID_ENCRYPTED_OBJECT');
  }
  const manifest = verifyManifest({
    headerBuf: encrypted.subarray(0, CPENC1_HEADER_SIZE),
    dek,
    userId,
    mediaId,
  });

  const expectedTotalSize =
    CPENC1_HEADER_SIZE + manifest.plaintextSize + manifest.totalBlocks * CPENC1_TAG_BYTES;
  if (encrypted.length !== expectedTotalSize) {
    throw new AppError('Encrypted object length mismatch.', 400, 'INVALID_ENCRYPTED_OBJECT');
  }

  const plainParts = [];
  for (let i = 0; i < manifest.totalBlocks; i += 1) {
    const offset = getEncryptedBlockOffset(i, manifest.blockSize);
    const encLen = getEncryptedBlockLength(manifest.plaintextSize, i, manifest.blockSize);
    plainParts.push(
      decryptBlock({
        dek,
        userId,
        mediaId,
        noncePrefix: manifest.noncePrefix,
        blockIndex: i,
        encryptedBlock: encrypted.subarray(offset, offset + encLen),
        plaintextSize: manifest.plaintextSize,
        formatVersion: manifest.formatVersion,
      })
    );
  }
  return Buffer.concat(plainParts);
}

export function mapPlaintextRangeToEncrypted({ start, end, plaintextSize, blockSize = CPENC1_BLOCK_SIZE }) {
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    !Number.isInteger(plaintextSize) ||
    start < 0 ||
    end < start ||
    end >= plaintextSize
  ) {
    throw new AppError('Invalid plaintext byte range.', 416, 'RANGE_NOT_SATISFIABLE');
  }
  const firstBlock = Math.floor(start / blockSize);
  const lastBlock = Math.floor(end / blockSize);
  const encryptedOffset = getEncryptedBlockOffset(firstBlock, blockSize);
  let encryptedLength = 0;
  for (let i = firstBlock; i <= lastBlock; i += 1) {
    encryptedLength += getEncryptedBlockLength(plaintextSize, i, blockSize);
  }
  return { firstBlock, lastBlock, encryptedOffset, encryptedLength };
}
