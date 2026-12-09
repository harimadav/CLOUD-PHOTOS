import test from 'node:test';
import assert from 'node:assert/strict';
import { createThumbnailCache } from '../../src/services/thumbnailCache.js';

test('thumbnailCache supports hit, miss, and invalidation', () => {
  const cache = createThumbnailCache();
  const payload = { buffer: Buffer.from('abc'), media: { mime_type: 'image/png' } };

  assert.equal(cache.get('u1', 'm1'), null);
  assert.equal(cache.set('u1', 'm1', payload), true);
  assert.equal(cache.get('u1', 'm1'), payload);
  assert.equal(cache.get('u2', 'm1'), null);

  cache.invalidate('u1', 'm1');
  assert.equal(cache.get('u1', 'm1'), null);
});

test('thumbnailCache expires entries after ttlMs', () => {
  let time = 1000;
  const cache = createThumbnailCache({ ttlMs: 500, now: () => time });
  const payload = { buffer: Buffer.from('abc') };

  cache.set('u1', 'm1', payload);
  assert.equal(cache.get('u1', 'm1'), payload);

  time += 600;
  assert.equal(cache.get('u1', 'm1'), null);
});

test('thumbnailCache evicts oldest entries when maxEntries or maxBytes is reached', () => {
  const cache = createThumbnailCache({ maxEntries: 2, maxBytes: 10, maxEntryBytes: 10 });
  cache.set('u1', 'm1', { buffer: Buffer.alloc(4) });
  cache.set('u1', 'm2', { buffer: Buffer.alloc(4) });
  cache.set('u1', 'm3', { buffer: Buffer.alloc(4) });

  assert.equal(cache.get('u1', 'm1'), null);
  assert.ok(cache.get('u1', 'm2'));
  assert.ok(cache.get('u1', 'm3'));
});

test('thumbnailCache deduplicates concurrent getOrFetch calls', async () => {
  const cache = createThumbnailCache();
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return { buffer: Buffer.from('pngbytes') };
  };

  const [r1, r2, r3] = await Promise.all([
    cache.getOrFetch('u1', 'm1', fetcher),
    cache.getOrFetch('u1', 'm1', fetcher),
    cache.getOrFetch('u1', 'm1', fetcher),
  ]);

  assert.equal(calls, 1);
  assert.equal(r1, r2);
  assert.equal(r2, r3);
});
