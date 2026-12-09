import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeLikePattern,
  parseListQuery,
  listUserMedia,
} from '../../src/services/mediaMetadataService.js';

test('escapeLikePattern escapes %, _, and backslashes', () => {
  assert.equal(escapeLikePattern('100%_test\\file'), '100\\%\\_test\\\\file');
});

test('parseListQuery trims search, treats empty as null, and rejects >100 chars', () => {
  assert.equal(parseListQuery({ search: '  vacation  ' }).search, 'vacation');
  assert.equal(parseListQuery({ search: '   ' }).search, null);
  assert.throws(
    () => parseListQuery({ search: 'a'.repeat(101) }),
    (err) => err.statusCode === 400 && err.code === 'INVALID_SEARCH_QUERY'
  );
});

test('listUserMedia applies escaped ilike filter on file_name with user_id and status', async () => {
  let capturedPattern = null;
  const fakeDb = {
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        limit: () => chain,
        ilike: (_col, pattern) => {
          capturedPattern = pattern;
          return chain;
        },
        then: (resolve) => resolve({ data: [], error: null }),
      };
      return chain;
    },
  };

  const res = await listUserMedia(
    { userId: 'u1', limit: 20, mediaType: null, cursor: null, search: 'IMG_2026%' },
    fakeDb
  );

  assert.equal(capturedPattern, '%IMG\\_2026\\%%');
  assert.deepEqual(res.items, []);
});

test('parseListQuery validates year, month, and day date filters', () => {
  const res = parseListQuery({ year: '2026', month: '12', day: '4' });
  assert.equal(res.year, 2026);
  assert.equal(res.month, 12);
  assert.equal(res.day, 4);

  assert.throws(
    () => parseListQuery({ month: '12' }),
    (err) => err.statusCode === 400 && err.code === 'INVALID_DATE_FILTER'
  );
  assert.throws(
    () => parseListQuery({ year: '2026', month: '2', day: '30' }),
    (err) => err.statusCode === 400 && err.code === 'INVALID_DATE_FILTER'
  );
});
