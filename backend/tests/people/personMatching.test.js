import test from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyFaceMatch,
  assignUnassignedFacesForMedia,
  selectDiverseExemplars,
  chooseBetterRepresentativeFace,
} from '../../src/services/personMatchingService.js';

function makeUnitVec(index, value = 1) {
  const v = new Array(128).fill(0);
  v[index] = value;
  return v;
}

test('classifyFaceMatch distinguishes high-confidence, ambiguous, and no-match', () => {
  const p1Vec = makeUnitVec(0, 1);
  const map = new Map([['person-1', [p1Vec]]]);
  const thresholds = { highThreshold: 0.72, lowThreshold: 0.50 };

  const high = classifyFaceMatch(makeUnitVec(0, 1), map, thresholds);
  assert.equal(high.status, 'HIGH_CONFIDENCE');
  assert.equal(high.personId, 'person-1');

  // cos(theta) = 0.60 -> ambiguous under { 0.72, 0.50 }
  const ambVec = new Array(128).fill(0);
  ambVec[0] = 0.60;
  ambVec[1] = 0.80;
  const amb = classifyFaceMatch(ambVec, map, thresholds);
  assert.equal(amb.status, 'AMBIGUOUS');
  assert.equal(amb.personId, null);

  const none = classifyFaceMatch(makeUnitVec(2, 1), map, thresholds);
  assert.equal(none.status, 'NO_MATCH');
  assert.equal(none.personId, null);
});

test('assignUnassignedFacesForMedia creates new people, matches existing, and leaves ambiguous unassigned', async () => {
  const updates = [];
  const createdPeople = [];
  const p1Vec = makeUnitVec(0, 1);
  const ambVec = new Array(128).fill(0);
  ambVec[0] = 0.35;
  ambVec[1] = Math.sqrt(1 - 0.35 * 0.35);
  const newVec = makeUnitVec(5, 1);

  const mockDb = {
    from(table) {
      if (table === 'faces') {
        return {
          select(cols) {
            if (cols === 'id, embedding') {
              return {
                eq: () => ({
                  eq: () => ({
                    is: () => ({
                      eq: async () => ({
                        data: [
                          { id: 'f-match', embedding: p1Vec },
                          { id: 'f-amb', embedding: ambVec },
                          { id: 'f-new', embedding: newVec },
                        ],
                        error: null,
                      }),
                    }),
                  }),
                }),
              };
            }
            return {
              eq: () => ({
                not: () => ({
                  eq: async () => ({
                    data: [{ person_id: 'person-1', embedding: p1Vec }],
                    error: null,
                  }),
                }),
              }),
            };
          },
          update(payload) {
            return {
              eq: (col, faceId) => ({
                eq: () => ({
                  is: async () => {
                    updates.push({ faceId, person_id: payload.person_id });
                    return { error: null };
                  },
                }),
              }),
            };
          },
        };
      }
      if (table === 'people') {
        return {
          insert(payload) {
            createdPeople.push(payload);
            return {
              select: () => ({
                single: async () => ({ data: { id: 'person-new' }, error: null }),
              }),
            };
          },
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  const res = await assignUnassignedFacesForMedia({ userId: 'u1', mediaId: 'm1' }, mockDb);
  assert.equal(res.assigned, 2);
  assert.equal(res.ambiguous, 1);
  assert.equal(res.createdPeople, 1);
  assert.deepEqual(updates, [
    { faceId: 'f-match', person_id: 'person-1' },
    { faceId: 'f-new', person_id: 'person-new' },
  ]);
  assert.equal(createdPeople[0].representative_face_id, 'f-new');
});

test('classifyFaceMatch returns AMBIGUOUS when best and second-best people are within margin', () => {
  const p1 = makeUnitVec(0, 1);
  const p2 = makeUnitVec(1, 1);
  const map = new Map([
    ['person-1', [p1]],
    ['person-2', [p2]],
  ]);
  const candidate = new Array(128).fill(0);
  candidate[0] = 0.72;
  candidate[1] = 0.6939;
  const res = classifyFaceMatch(candidate, map, { highThreshold: 0.42, lowThreshold: 0.30 });
  assert.equal(res.status, 'AMBIGUOUS');
  assert.equal(res.personId, null);
});

test('selectDiverseExemplars prioritizes higher-quality faces and avoids near-duplicate dominance', () => {
  const v1 = makeUnitVec(0, 1);
  const v1Dup = makeUnitVec(0, 1);
  const v2 = makeUnitVec(1, 1);
  const selected = selectDiverseExemplars([
    { embedding: v1, bbox: { x1: 0, y1: 0, x2: 0.1, y2: 0.1 }, confidence: 0.7 },
    { embedding: v1Dup, bbox: { x1: 0, y1: 0, x2: 0.4, y2: 0.4 }, confidence: 0.99 },
    { embedding: v2, bbox: { x1: 0, y1: 0, x2: 0.2, y2: 0.2 }, confidence: 0.9 },
  ], 2);
  assert.equal(selected.length, 2);
  assert.deepEqual(selected[0], v1Dup);
  assert.deepEqual(selected[1], v2);
});

test('chooseBetterRepresentativeFace upgrades only when candidate is substantially higher quality', () => {
  const small = { id: 'f1', bbox: { x1: 0, y1: 0, x2: 0.1, y2: 0.1 }, confidence: 0.8 };
  const slightlyBetter = { id: 'f2', bbox: { x1: 0, y1: 0, x2: 0.11, y2: 0.11 }, confidence: 0.85 };
  const muchBetter = { id: 'f3', bbox: { x1: 0, y1: 0, x2: 0.3, y2: 0.3 }, confidence: 0.95 };

  assert.equal(chooseBetterRepresentativeFace(small, slightlyBetter).id, 'f1');
  assert.equal(chooseBetterRepresentativeFace(small, muchBetter).id, 'f3');
});

test('classifyFaceMatch requires multi-exemplar support for borderline matches on established people', () => {
  const e1 = makeUnitVec(0, 1);
  const e2 = makeUnitVec(1, 1);
  const e3 = makeUnitVec(2, 1);
  const map = new Map([['person-1', [e1, e2, e3]]]);

  const borderlineSingle = new Array(128).fill(0);
  borderlineSingle[0] = 0.45;
  borderlineSingle[3] = Math.sqrt(1 - 0.45 * 0.45);
  const res = classifyFaceMatch(borderlineSingle, map, { highThreshold: 0.42, lowThreshold: 0.30 });
  assert.equal(res.status, 'AMBIGUOUS');
  assert.equal(res.personId, null);
});

test('classifyFaceMatch does not let duplicate exemplars manufacture multi-exemplar agreement', () => {
  const e1 = makeUnitVec(0, 1);
  const e1Dup = makeUnitVec(0, 1);
  const e2 = makeUnitVec(1, 1);
  const map = new Map([['person-1', [e1, e1Dup, e2]]]);

  const borderline = new Array(128).fill(0);
  borderline[0] = 0.45;
  borderline[3] = Math.sqrt(1 - 0.45 * 0.45);
  const res = classifyFaceMatch(borderline, map, { highThreshold: 0.42, lowThreshold: 0.30 });
  assert.equal(res.status, 'AMBIGUOUS');
  assert.equal(res.personId, null);
});
