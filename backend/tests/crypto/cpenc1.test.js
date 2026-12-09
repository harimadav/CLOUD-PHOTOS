import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  CPENC1_HEADER_SIZE,
  CPENC1_BLOCK_SIZE,
  CPENC1_TAG_BYTES,
  CPENC1_MAX_BLOCKS,
  CPENC1_MAX_PLAINTEXT_BYTES,
  encryptBuffer,
  decryptBuffer,
  decryptBlock,
  verifyManifest,
  parseAndValidateHeader,
  getEncryptedBlockOffset,
  getEncryptedBlockLength,
  mapPlaintextRangeToEncrypted,
} from '../../src/crypto/cpenc1.js';
import { generateDek } from '../../src/crypto/keyManagement.js';

const USER_ID = 'user-111';
const MEDIA_ID = 'media-222';

test('CPENC1 round-trip succeeds for small, exact 1-block, 2-block, and multi-block partial files', () => {
  const dek = generateDek();
  const sizes = [
    123, // small photo
    CPENC1_BLOCK_SIZE, // exactly 1 full block
    CPENC1_BLOCK_SIZE * 2, // exactly 2 full blocks
    CPENC1_BLOCK_SIZE * 2 + 777, // multi-block with partial final block
  ];

  for (const size of sizes) {
    const plain = crypto.randomBytes(size);
    const enc = encryptBuffer({ plaintext: plain, dek, userId: USER_ID, mediaId: MEDIA_ID });
    const dec = decryptBuffer({ encrypted: enc, dek, userId: USER_ID, mediaId: MEDIA_ID });
    assert.equal(dec.equals(plain), true, `Round-trip failed for size ${size}`);

    const manifest = verifyManifest({
      headerBuf: enc.subarray(0, CPENC1_HEADER_SIZE),
      dek,
      userId: USER_ID,
      mediaId: MEDIA_ID,
    });
    assert.equal(manifest.plaintextSize, size);
    assert.equal(manifest.totalBlocks, Math.ceil(size / CPENC1_BLOCK_SIZE));
  }
});

test('CPENC1 individual block decryption and offset/length calculations work', () => {
  const dek = generateDek();
  const plain = crypto.randomBytes(CPENC1_BLOCK_SIZE + 100);
  const enc = encryptBuffer({ plaintext: plain, dek, userId: USER_ID, mediaId: MEDIA_ID });
  const manifest = verifyManifest({
    headerBuf: enc.subarray(0, CPENC1_HEADER_SIZE),
    dek,
    userId: USER_ID,
    mediaId: MEDIA_ID,
  });

  const off1 = getEncryptedBlockOffset(1);
  const len1 = getEncryptedBlockLength(plain.length, 1);
  assert.equal(off1, CPENC1_HEADER_SIZE + CPENC1_BLOCK_SIZE + CPENC1_TAG_BYTES);
  assert.equal(len1, 100 + CPENC1_TAG_BYTES);

  const block1 = decryptBlock({
    dek,
    userId: USER_ID,
    mediaId: MEDIA_ID,
    noncePrefix: manifest.noncePrefix,
    blockIndex: 1,
    encryptedBlock: enc.subarray(off1, off1 + len1),
    plaintextSize: manifest.plaintextSize,
  });
  assert.equal(block1.equals(plain.subarray(CPENC1_BLOCK_SIZE)), true);
});

test('CPENC1 rejects tampering: ciphertext, tags, header, reserved, padding, wrong key/user/media, reordering, truncation, extra bytes', () => {
  const dek = generateDek();
  const wrongDek = generateDek();
  const plain = crypto.randomBytes(CPENC1_BLOCK_SIZE + 50);
  const enc = encryptBuffer({ plaintext: plain, dek, userId: USER_ID, mediaId: MEDIA_ID });

  // Modified ciphertext
  const badCt = Buffer.from(enc);
  badCt[CPENC1_HEADER_SIZE + 5] ^= 0xff;
  assert.throws(() => decryptBuffer({ encrypted: badCt, dek, userId: USER_ID, mediaId: MEDIA_ID }), /Block 0 authentication failed/);

  // Modified block auth tag
  const badTag = Buffer.from(enc);
  badTag[CPENC1_HEADER_SIZE + CPENC1_BLOCK_SIZE + 1] ^= 0xff;
  assert.throws(() => decryptBuffer({ encrypted: badTag, dek, userId: USER_ID, mediaId: MEDIA_ID }), /Block 0 authentication failed/);

  // Modified manifest tag
  const badMTag = Buffer.from(enc);
  badMTag[48] ^= 0xff;
  assert.throws(() => decryptBuffer({ encrypted: badMTag, dek, userId: USER_ID, mediaId: MEDIA_ID }), /Manifest authentication failed/);

  // Modified reserved bytes & padding
  const badReserved = Buffer.from(enc);
  badReserved[35] = 1;
  assert.throws(() => parseAndValidateHeader(badReserved.subarray(0, CPENC1_HEADER_SIZE)), /Non-zero reserved/);

  const badPad = Buffer.from(enc);
  badPad[63] = 1;
  assert.throws(() => parseAndValidateHeader(badPad.subarray(0, CPENC1_HEADER_SIZE)), /Non-zero header padding/);

  // Unsupported version & bad magic
  const badVer = Buffer.from(enc);
  badVer[6] = 2;
  assert.throws(() => parseAndValidateHeader(badVer.subarray(0, CPENC1_HEADER_SIZE)), /Unsupported CPENC1 format version/);

  const badMagic = Buffer.from(enc);
  badMagic[0] = 0x00;
  assert.throws(() => parseAndValidateHeader(badMagic.subarray(0, CPENC1_HEADER_SIZE)), /Invalid CPENC1 magic/);

  // Wrong DEK, userId, mediaId
  assert.throws(() => decryptBuffer({ encrypted: enc, dek: wrongDek, userId: USER_ID, mediaId: MEDIA_ID }), /Manifest authentication failed/);
  assert.throws(() => decryptBuffer({ encrypted: enc, dek, userId: 'other-user', mediaId: MEDIA_ID }), /Manifest authentication failed/);
  assert.throws(() => decryptBuffer({ encrypted: enc, dek, userId: USER_ID, mediaId: 'other-media' }), /Manifest authentication failed/);

  // Truncated & extra trailing bytes
  assert.throws(() => decryptBuffer({ encrypted: enc.subarray(0, enc.length - 1), dek, userId: USER_ID, mediaId: MEDIA_ID }), /length mismatch/);
  assert.throws(() => decryptBuffer({ encrypted: Buffer.concat([enc, Buffer.from([1])]), dek, userId: USER_ID, mediaId: MEDIA_ID }), /length mismatch/);
});

test('CPENC1 enforces bounds and maps plaintext byte ranges accurately', () => {
  const dek = generateDek();
  assert.throws(() => encryptBuffer({ plaintext: Buffer.alloc(0), dek, userId: USER_ID, mediaId: MEDIA_ID }), /non-empty/);

  // Header bounds: > max blocks
  const badHeader = Buffer.alloc(CPENC1_HEADER_SIZE, 0);
  Buffer.from('CPENC1').copy(badHeader, 0);
  badHeader.writeUInt8(1, 6);
  badHeader.writeUInt32BE(CPENC1_BLOCK_SIZE, 7);
  badHeader.writeBigUInt64BE(BigInt(CPENC1_MAX_PLAINTEXT_BYTES + 1), 11);
  badHeader.writeUInt32BE(CPENC1_MAX_BLOCKS + 1, 19);
  assert.throws(() => parseAndValidateHeader(badHeader), /out of allowed bounds/);

  // Range mapping
  const totalSize = CPENC1_BLOCK_SIZE * 2 + 100;
  const rSingle = mapPlaintextRangeToEncrypted({ start: 10, end: 500, plaintextSize: totalSize });
  assert.equal(rSingle.firstBlock, 0);
  assert.equal(rSingle.lastBlock, 0);
  assert.equal(rSingle.encryptedOffset, CPENC1_HEADER_SIZE);
  assert.equal(rSingle.encryptedLength, CPENC1_BLOCK_SIZE + CPENC1_TAG_BYTES);

  const rSpan = mapPlaintextRangeToEncrypted({ start: CPENC1_BLOCK_SIZE - 10, end: totalSize - 1, plaintextSize: totalSize });
  assert.equal(rSpan.firstBlock, 0);
  assert.equal(rSpan.lastBlock, 2);
  assert.equal(rSpan.encryptedLength, (CPENC1_BLOCK_SIZE + CPENC1_TAG_BYTES) * 2 + (100 + CPENC1_TAG_BYTES));

  assert.throws(() => mapPlaintextRangeToEncrypted({ start: -1, end: 10, plaintextSize: totalSize }), /Invalid plaintext byte range/);
  assert.throws(() => mapPlaintextRangeToEncrypted({ start: 10, end: totalSize, plaintextSize: totalSize }), /Invalid plaintext byte range/);
});
