import test from 'node:test';
import assert from 'node:assert/strict';

import { parseSearchQuery } from '../src/utils/searchQueryParser.js';

test('parseSearchQuery parses year-only queries', () => {
  assert.deepEqual(parseSearchQuery('2026', 2026), {
    search: null,
    year: 2026,
    month: null,
    day: null,
  });
});

test('parseSearchQuery parses month-only queries using currentYear', () => {
  assert.deepEqual(parseSearchQuery('december', 2026), {
    search: null,
    year: 2026,
    month: 12,
    day: null,
  });
});

test('parseSearchQuery parses day + month queries in either order', () => {
  assert.deepEqual(parseSearchQuery('3 december', 2026), {
    search: null,
    year: 2026,
    month: 12,
    day: 3,
  });
  assert.deepEqual(parseSearchQuery('dec 3, 2025', 2026), {
    search: null,
    year: 2025,
    month: 12,
    day: 3,
  });
});

test('parseSearchQuery falls back to filename search for non-date queries', () => {
  assert.deepEqual(parseSearchQuery('vacation.mp4', 2026), {
    search: 'vacation.mp4',
    year: null,
    month: null,
    day: null,
  });
});
