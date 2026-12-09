import { supabaseAdmin } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { cosineSimilarity } from './faceEngineService.js';

const userMatchingLocks = new Map();

async function withUserMatchingLock(userId, fn) {
  const prev = userMatchingLocks.get(userId) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  userMatchingLocks.set(userId, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (userMatchingLocks.get(userId) === next) {
      userMatchingLocks.delete(userId);
    }
  }
}

export function getMatchingThresholds() {
  const high = Number(process.env.FACE_MATCH_HIGH_THRESHOLD ?? 0.42);
  const low = Number(process.env.FACE_MATCH_LOW_THRESHOLD ?? 0.30);
  return {
    highThreshold: Number.isFinite(high) ? high : 0.42,
    lowThreshold: Number.isFinite(low) ? low : 0.30,
  };
}

export function chooseBetterRepresentativeFace(currentFace, candidateFace) {
  const score = (f) => {
    if (!f?.bbox) return 0;
    const area = Math.max(0, (f.bbox.x2 - f.bbox.x1) * (f.bbox.y2 - f.bbox.y1));
    const conf = typeof f.confidence === 'number' ? f.confidence : 0.9;
    return area * conf;
  };
  if (!currentFace) return candidateFace;
  if (!candidateFace) return currentFace;
  return score(candidateFace) > score(currentFace) * 1.5 ? candidateFace : currentFace;
}

export function selectDiverseExemplars(candidates, maxExemplars = 24) {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];
  const scored = candidates
    .filter((c) => Array.isArray(c?.embedding) && c.embedding.length === 128)
    .map((c) => {
      const area = c.bbox ? Math.max(0, (c.bbox.x2 - c.bbox.x1) * (c.bbox.y2 - c.bbox.y1)) : 0.05;
      const conf = typeof c.confidence === 'number' ? c.confidence : 0.9;
      return { ...c, qualityScore: area * conf };
    })
    .sort((a, b) => b.qualityScore - a.qualityScore);

  const selected = [];
  const overflow = [];
  for (const item of scored) {
    if (selected.length >= maxExemplars) break;
    const isNearDuplicate = selected.some((s) => cosineSimilarity(s.embedding, item.embedding) >= 0.92);
    if (!isNearDuplicate) {
      selected.push(item);
    } else {
      overflow.push(item);
    }
  }
  for (const item of overflow) {
    if (selected.length >= maxExemplars) break;
    selected.push(item);
  }
  return selected.map((s) => s.embedding);
}

/**
 * Compare a normalized 128-D embedding against a user's per-person exemplar embeddings.
 * Never logs or exposes raw embeddings.
 */
export function classifyFaceMatch(candidateEmbedding, personExemplarsMap, thresholds = getMatchingThresholds()) {
  if (!Array.isArray(candidateEmbedding) || candidateEmbedding.length !== 128) {
    throw new AppError('Invalid face embedding for matching.', 400, 'INVALID_EMBEDDING');
  }

  let bestPersonId = null;
  let bestSimilarity = -1;
  let bestSupportCount = 0;
  let bestTotalExemplars = 0;
  let secondBestSimilarity = -1;

  for (const [personId, exemplars] of personExemplarsMap.entries()) {
    let personBest = -1;
    const independentSupporting = [];
    let validExemplars = 0;
    for (const exemplar of exemplars) {
      if (!Array.isArray(exemplar) || exemplar.length !== 128) continue;
      validExemplars += 1;
      const sim = cosineSimilarity(candidateEmbedding, exemplar);
      if (sim >= thresholds.lowThreshold) {
        const isDuplicateSupport = independentSupporting.some(
          (prev) => cosineSimilarity(prev, exemplar) >= 0.92
        );
        if (!isDuplicateSupport) {
          independentSupporting.push(exemplar);
        }
      }
      if (sim > personBest) {
        personBest = sim;
      }
    }
    if (personBest > bestSimilarity) {
      secondBestSimilarity = bestSimilarity;
      bestSimilarity = personBest;
      bestPersonId = personId;
      bestSupportCount = independentSupporting.length;
      bestTotalExemplars = validExemplars;
    } else if (personBest > secondBestSimilarity) {
      secondBestSimilarity = personBest;
    }
  }

  const minMargin = 0.05;
  if (bestPersonId && bestSimilarity >= thresholds.highThreshold) {
    if (secondBestSimilarity >= thresholds.lowThreshold && bestSimilarity - secondBestSimilarity < minMargin) {
      return { status: 'AMBIGUOUS', personId: null, similarity: bestSimilarity };
    }
    if (
      bestTotalExemplars >= 3 &&
      bestSupportCount < 2 &&
      bestSimilarity < thresholds.highThreshold + 0.08
    ) {
      return { status: 'AMBIGUOUS', personId: null, similarity: bestSimilarity };
    }
    return { status: 'HIGH_CONFIDENCE', personId: bestPersonId, similarity: bestSimilarity };
  }
  if (bestPersonId && bestSimilarity >= thresholds.lowThreshold) {
    return { status: 'AMBIGUOUS', personId: null, similarity: bestSimilarity };
  }
  return { status: 'NO_MATCH', personId: null, similarity: bestSimilarity };
}

export async function assignUnassignedFacesForMedia(
  { userId, mediaId, thresholds = getMatchingThresholds() },
  db = supabaseAdmin
) {
  if (!userId || !mediaId) {
    throw new AppError('userId and mediaId are required.', 400, 'INVALID_INPUT');
  }

  return withUserMatchingLock(userId, async () => {

  const { data: unassigned, error: unassignedErr } = await db
    .from('faces')
    .select('id, embedding')
    .eq('user_id', userId)
    .eq('media_id', mediaId)
    .is('person_id', null)
    .eq('is_stale', false);

  if (unassignedErr) {
    throw new AppError('Failed to load unassigned faces.', 500, 'DB_ERROR');
  }
  if (!unassigned || unassigned.length === 0) {
    return { assigned: 0, ambiguous: 0, createdPeople: 0 };
  }

  const { data: existing, error: existingErr } = await db
    .from('faces')
    .select('person_id, embedding')
    .eq('user_id', userId)
    .not('person_id', 'is', null)
    .eq('is_stale', false);

  if (existingErr) {
    throw new AppError('Failed to load existing person exemplars.', 500, 'DB_ERROR');
  }

  const rawExemplarsMap = new Map();
  for (const row of existing || []) {
    if (!rawExemplarsMap.has(row.person_id)) {
      rawExemplarsMap.set(row.person_id, []);
    }
    rawExemplarsMap.get(row.person_id).push(row);
  }
  const personExemplarsMap = new Map();
  for (const [personId, rows] of rawExemplarsMap.entries()) {
    personExemplarsMap.set(personId, selectDiverseExemplars(rows, 24));
  }

  let assigned = 0;
  let ambiguous = 0;
  let createdPeople = 0;

  for (const face of unassigned) {
    const match = classifyFaceMatch(face.embedding, personExemplarsMap, thresholds);

    if (match.status === 'HIGH_CONFIDENCE') {
      const { error: updateErr } = await db
        .from('faces')
        .update({ person_id: match.personId })
        .eq('id', face.id)
        .eq('user_id', userId)
        .is('person_id', null);
      if (updateErr) {
        throw new AppError('Failed to assign face to existing person.', 500, 'DB_ERROR');
      }
      const list = personExemplarsMap.get(match.personId);
      if (list && list.length < 24) {
        list.push(face.embedding);
      }
      assigned += 1;
    } else if (match.status === 'AMBIGUOUS') {
      ambiguous += 1;
    } else {
      const { data: newPerson, error: createErr } = await db
        .from('people')
        .insert({ user_id: userId, representative_face_id: face.id })
        .select('id')
        .single();
      if (createErr || !newPerson) {
        throw new AppError('Failed to create person group.', 500, 'DB_ERROR');
      }

      const { error: linkErr } = await db
        .from('faces')
        .update({ person_id: newPerson.id })
        .eq('id', face.id)
        .eq('user_id', userId)
        .is('person_id', null);
      if (linkErr) {
        throw new AppError('Failed to link face to new person.', 500, 'DB_ERROR');
      }

      personExemplarsMap.set(newPerson.id, [face.embedding]);
      createdPeople += 1;
      assigned += 1;
    }
  }

  return { assigned, ambiguous, createdPeople };
  });
}
