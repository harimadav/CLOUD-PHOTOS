import test from 'node:test';
import assert from 'node:assert/strict';

import {
    MAX_CONCURRENT_THUMBNAIL_FETCHES,
    enqueueThumbnailFetch,
    deduplicateInFlight,
} from '../src/utils/thumbnailQueue.js';

test('enqueueThumbnailFetch limits concurrency to 3 active requests and continues after success', async () => {
    assert.equal(MAX_CONCURRENT_THUMBNAIL_FETCHES, 3);
    let active = 0;
    let maxActive = 0;

    const tasks = Array.from({ length: 7 }, (_, index) =>
        enqueueThumbnailFetch(async () => {
            active += 1;
            maxActive = Math.max(maxActive, active);
            await new Promise((resolve) => setTimeout(resolve, 20));
            active -= 1;
            return index;
        })
    );

    const results = await Promise.all(tasks);
    assert.deepEqual(results, [0, 1, 2, 3, 4, 5, 6]);
    assert.equal(maxActive, 3);
});

test('enqueueThumbnailFetch continues queued requests after failures without blocking', async () => {
    const tasks = [
        enqueueThumbnailFetch(async () => {
            throw new Error('boom-1');
        }),
        enqueueThumbnailFetch(async () => {
            throw new Error('boom-2');
        }),
        enqueueThumbnailFetch(async () => {
            throw new Error('boom-3');
        }),
        enqueueThumbnailFetch(async () => 'ok-4'),
        enqueueThumbnailFetch(async () => 'ok-5'),
    ];

    const settled = await Promise.allSettled(tasks);
    assert.equal(settled[0].status, 'rejected');
    assert.equal(settled[1].status, 'rejected');
    assert.equal(settled[2].status, 'rejected');
    assert.deepEqual(settled[3], { status: 'fulfilled', value: 'ok-4' });
    assert.deepEqual(settled[4], { status: 'fulfilled', value: 'ok-5' });
});

test('deduplicateInFlight shares a single in-flight request for duplicate keys', async () => {
    const inFlight = new Map();
    let executions = 0;

    const task = async () => {
        executions += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return 'blob-url';
    };

    const [a, b, c] = await Promise.all([
        deduplicateInFlight(inFlight, 'user:media-1', task),
        deduplicateInFlight(inFlight, 'user:media-1', task),
        deduplicateInFlight(inFlight, 'user:media-1', task),
    ]);

    assert.equal(executions, 1);
    assert.equal(a, 'blob-url');
    assert.equal(b, 'blob-url');
    assert.equal(c, 'blob-url');
    assert.equal(inFlight.size, 0);
});
