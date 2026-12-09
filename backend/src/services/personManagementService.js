import sharp from 'sharp';
import { supabaseAdmin } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { serializeMediaItem } from './mediaMetadataService.js';
import { cosineSimilarity } from './faceEngineService.js';
import { getMatchingThresholds } from './personMatchingService.js';
import {
  buildMediaThumbnailPath,
  buildPersonAvatarPath,
  downloadStorageObject,
  uploadStorageObject,
} from './thumbnailStorageService.js';
import { fetchMediaBytesForUser } from './mediaDeliveryService.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertUuid(value, label = 'ID') {
  if (!UUID_REGEX.test(String(value || ''))) {
    throw new AppError(`Invalid ${label} format.`, 400, 'INVALID_ID');
  }
}

export async function listUserPeople({ userId, limit = 50, offset = 0 }, db = supabaseAdmin) {
  const safeLimit = Math.min(Math.max(1, Number(limit) || 50), 100);
  const safeOffset = Math.max(0, Number(offset) || 0);

  const { data: people, error } = await db
    .from('people')
    .select('id, name, representative_face_id, created_at, updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .order('id', { ascending: true })
    .range(safeOffset, safeOffset + safeLimit - 1);

  if (error) {
    throw new AppError('Failed to list people.', 500, 'DB_ERROR');
  }
  if (!people || people.length === 0) {
    return { items: [], pagination: { limit: safeLimit, offset: safeOffset, hasMore: false } };
  }

  const personIds = people.map((p) => p.id);
  const { data: faceRows, error: facesErr } = await db
    .from('faces')
    .select('id, person_id, media_id, bbox, media!inner(status)')
    .eq('user_id', userId)
    .in('person_id', personIds)
    .eq('is_stale', false)
    .eq('media.status', 'active');

  if (facesErr) {
    throw new AppError('Failed to load person photo counts.', 500, 'DB_ERROR');
  }

  const mediaByPerson = new Map();
  const faceToMedia = new Map();
  const faceToBbox = new Map();
  for (const row of faceRows || []) {
    faceToMedia.set(row.id, row.media_id);
    if (row.bbox) faceToBbox.set(row.id, row.bbox);
    if (!mediaByPerson.has(row.person_id)) {
      mediaByPerson.set(row.person_id, new Set());
    }
    mediaByPerson.get(row.person_id).add(row.media_id);
  }

  const items = people.map((p) => ({
    id: p.id,
    name: p.name,
    representativeFaceId: p.representative_face_id,
    representativeMediaId: p.representative_face_id ? faceToMedia.get(p.representative_face_id) || null : null,
    representativeBbox: p.representative_face_id ? faceToBbox.get(p.representative_face_id) || null : null,
    photoCount: mediaByPerson.get(p.id)?.size || 0,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  }));

  return {
    items,
    pagination: {
      limit: safeLimit,
      offset: safeOffset,
      hasMore: people.length === safeLimit,
    },
  };
}

export async function listPersonMedia({ userId, personId, limit = 50, offset = 0 }, db = supabaseAdmin) {
  assertUuid(personId, 'person ID');
  const safeLimit = Math.min(Math.max(1, Number(limit) || 50), 100);
  const safeOffset = Math.max(0, Number(offset) || 0);

  const { data: person, error: personErr } = await db
    .from('people')
    .select('id, name, representative_face_id')
    .eq('id', personId)
    .eq('user_id', userId)
    .maybeSingle();

  if (personErr) throw new AppError('Failed to verify person.', 500, 'DB_ERROR');
  if (!person) throw new AppError('Person not found.', 404, 'PERSON_NOT_FOUND');

  const { data: faceRows, error: facesErr } = await db
    .from('faces')
    .select('id, media_id, media!inner(*)')
    .eq('user_id', userId)
    .eq('person_id', personId)
    .eq('is_stale', false)
    .eq('media.status', 'active');

  if (facesErr) throw new AppError('Failed to load person media.', 500, 'DB_ERROR');

  const seenMedia = new Set();
  const uniqueMedia = [];
  for (const row of faceRows || []) {
    if (row.media && !seenMedia.has(row.media_id)) {
      seenMedia.add(row.media_id);
      uniqueMedia.push({ media: row.media, faceId: row.id });
    }
  }

  uniqueMedia.sort((a, b) => {
    const cmp = new Date(b.media.created_at).getTime() - new Date(a.media.created_at).getTime();
    return cmp !== 0 ? cmp : String(b.media.id).localeCompare(String(a.media.id));
  });

  const paged = uniqueMedia
    .slice(safeOffset, safeOffset + safeLimit)
    .map(({ media, faceId }) => ({ ...serializeMediaItem(media), faceId }));
  return {
    person: {
      id: person.id,
      name: person.name,
      representativeFaceId: person.representative_face_id,
    },
    items: paged,
    pagination: {
      limit: safeLimit,
      offset: safeOffset,
      total: uniqueMedia.length,
      hasMore: safeOffset + safeLimit < uniqueMedia.length,
    },
  };
}

export async function renameUserPerson({ userId, personId, name }, db = supabaseAdmin) {
  assertUuid(personId, 'person ID');
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed || trimmed.length > 120) {
    throw new AppError('Person name must be between 1 and 120 characters.', 400, 'INVALID_NAME');
  }

  const { data, error } = await db
    .from('people')
    .update({ name: trimmed, updated_at: new Date().toISOString() })
    .eq('id', personId)
    .eq('user_id', userId)
    .select('id, name, representative_face_id, updated_at')
    .maybeSingle();

  if (error) throw new AppError('Failed to rename person.', 500, 'DB_ERROR');
  if (!data) throw new AppError('Person not found.', 404, 'PERSON_NOT_FOUND');

  return {
    id: data.id,
    name: data.name,
    representativeFaceId: data.representative_face_id,
    updatedAt: data.updated_at,
  };
}

export async function mergeUserPeople({ userId, sourcePersonId, destinationPersonId }, db = supabaseAdmin) {
  assertUuid(sourcePersonId, 'sourcePersonId');
  assertUuid(destinationPersonId, 'destinationPersonId');
  if (sourcePersonId === destinationPersonId) {
    throw new AppError('Source and destination person IDs must be different.', 400, 'INVALID_MERGE');
  }

  const { data: people, error: fetchErr } = await db
    .from('people')
    .select('id, representative_face_id')
    .eq('user_id', userId)
    .in('id', [sourcePersonId, destinationPersonId]);

  if (fetchErr) throw new AppError('Failed to verify people for merge.', 500, 'DB_ERROR');
  const source = people?.find((p) => p.id === sourcePersonId);
  const dest = people?.find((p) => p.id === destinationPersonId);
  if (!source || !dest) {
    throw new AppError('Source or destination person not found.', 404, 'PERSON_NOT_FOUND');
  }

  const { error: reassignErr } = await db
    .from('faces')
    .update({ person_id: destinationPersonId, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('person_id', sourcePersonId)
    .eq('is_stale', false);

  if (reassignErr) throw new AppError('Failed to reassign faces during merge.', 500, 'DB_ERROR');

  if (!dest.representative_face_id && source.representative_face_id) {
    await db
      .from('people')
      .update({ representative_face_id: source.representative_face_id, updated_at: new Date().toISOString() })
      .eq('id', destinationPersonId)
      .eq('user_id', userId);
  }

  const { error: deleteErr } = await db
    .from('people')
    .delete()
    .eq('id', sourcePersonId)
    .eq('user_id', userId);

  if (deleteErr) throw new AppError('Failed to remove merged source person.', 500, 'DB_ERROR');

  return { merged: true, sourcePersonId, destinationPersonId };
}

export async function splitUserPerson(
  { userId, personId, faceIds, createNewPerson = true, newName = null },
  db = supabaseAdmin
) {
  assertUuid(personId, 'person ID');
  if (!Array.isArray(faceIds) || faceIds.length === 0 || faceIds.length > 100) {
    throw new AppError('faceIds must be a non-empty array of at most 100 IDs.', 400, 'INVALID_FACE_IDS');
  }
  const uniqueFaceIds = [...new Set(faceIds.map((id) => String(id || '').trim()))];
  uniqueFaceIds.forEach((id) => assertUuid(id, 'face ID'));

  const { data: person, error: personErr } = await db
    .from('people')
    .select('id, representative_face_id')
    .eq('id', personId)
    .eq('user_id', userId)
    .maybeSingle();

  if (personErr) throw new AppError('Failed to verify person.', 500, 'DB_ERROR');
  if (!person) throw new AppError('Person not found.', 404, 'PERSON_NOT_FOUND');

  const { data: matchingFaces, error: facesErr } = await db
    .from('faces')
    .select('id')
    .eq('user_id', userId)
    .eq('person_id', personId)
    .in('id', uniqueFaceIds);

  if (facesErr) throw new AppError('Failed to verify faces.', 500, 'DB_ERROR');
  if (!matchingFaces || matchingFaces.length !== uniqueFaceIds.length) {
    throw new AppError('One or more faces do not belong to this person.', 400, 'INVALID_FACE_OWNERSHIP');
  }

  let newPersonId = null;
  if (createNewPerson) {
    const trimmedName = typeof newName === 'string' && newName.trim() ? newName.trim().slice(0, 120) : null;
    const { data: created, error: createErr } = await db
      .from('people')
      .insert({ user_id: userId, name: trimmedName, representative_face_id: uniqueFaceIds[0] })
      .select('id')
      .single();
    if (createErr || !created) throw new AppError('Failed to create split person.', 500, 'DB_ERROR');
    newPersonId = created.id;
  }

  const { error: updateErr } = await db
    .from('faces')
    .update({ person_id: newPersonId, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('person_id', personId)
    .in('id', uniqueFaceIds);

  if (updateErr) throw new AppError('Failed to update split faces.', 500, 'DB_ERROR');

  if (person.representative_face_id && uniqueFaceIds.includes(person.representative_face_id)) {
    await db
      .from('people')
      .update({ representative_face_id: null, updated_at: new Date().toISOString() })
      .eq('id', personId)
      .eq('user_id', userId);
  }

  return { split: true, sourcePersonId: personId, newPersonId, movedCount: uniqueFaceIds.length };
}

export async function removeFaceFromPerson({ userId, personId, faceId }, db = supabaseAdmin) {
  assertUuid(personId, 'person ID');
  assertUuid(faceId, 'face ID');

  const { data: face, error: fetchErr } = await db
    .from('faces')
    .select('id, person_id')
    .eq('id', faceId)
    .eq('user_id', userId)
    .eq('person_id', personId)
    .maybeSingle();

  if (fetchErr) throw new AppError('Failed to verify face association.', 500, 'DB_ERROR');
  if (!face) throw new AppError('Face association not found.', 404, 'FACE_NOT_FOUND');

  const { error: updateErr } = await db
    .from('faces')
    .update({ person_id: null, updated_at: new Date().toISOString() })
    .eq('id', faceId)
    .eq('user_id', userId);

  if (updateErr) throw new AppError('Failed to remove face association.', 500, 'DB_ERROR');

  await db
    .from('people')
    .update({ representative_face_id: null, updated_at: new Date().toISOString() })
    .eq('id', personId)
    .eq('user_id', userId)
    .eq('representative_face_id', faceId);

  return { removed: true, personId, faceId };
}

export async function updatePersonRepresentative({ userId, personId, faceId }, db = supabaseAdmin) {
  assertUuid(personId, 'person ID');
  assertUuid(faceId, 'face ID');

  const { data: face, error: faceErr } = await db
    .from('faces')
    .select('id, is_stale, media!inner(status)')
    .eq('id', faceId)
    .eq('user_id', userId)
    .eq('person_id', personId)
    .eq('is_stale', false)
    .eq('media.status', 'active')
    .maybeSingle();

  if (faceErr) throw new AppError('Failed to verify representative face.', 500, 'DB_ERROR');
  if (!face) throw new AppError('Eligible face not found for this person.', 404, 'FACE_NOT_FOUND');

  const { data, error } = await db
    .from('people')
    .update({ representative_face_id: faceId, updated_at: new Date().toISOString() })
    .eq('id', personId)
    .eq('user_id', userId)
    .select('id, name, representative_face_id, updated_at')
    .maybeSingle();

  if (error) throw new AppError('Failed to update representative face.', 500, 'DB_ERROR');
  if (!data) throw new AppError('Person not found.', 404, 'PERSON_NOT_FOUND');

  return {
    id: data.id,
    name: data.name,
    representativeFaceId: data.representative_face_id,
    updatedAt: data.updated_at,
  };
}

export async function deleteUserPerson({ userId, personId }, db = supabaseAdmin) {
  assertUuid(personId, 'person ID');

  const { data, error } = await db
    .from('people')
    .delete()
    .eq('id', personId)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle();

  if (error) throw new AppError('Failed to delete person.', 500, 'DB_ERROR');
  if (!data) throw new AppError('Person not found.', 404, 'PERSON_NOT_FOUND');

  return { deleted: true, id: data.id };
}

export async function getPersonAvatarBuffer({ userId, personId }, db = supabaseAdmin) {
  assertUuid(personId, 'person ID');

  const { data: person, error: personErr } = await db
    .from('people')
    .select('id, representative_face_id')
    .eq('id', personId)
    .eq('user_id', userId)
    .maybeSingle();

  if (personErr) throw new AppError('Failed to load person.', 500, 'DB_ERROR');
  if (!person || !person.representative_face_id) {
    throw new AppError('Representative face not found.', 404, 'AVATAR_NOT_FOUND');
  }

  const avatarPath = buildPersonAvatarPath(userId, personId, person.representative_face_id);
  const cachedAvatar = await downloadStorageObject(avatarPath, db).catch(() => null);
  if (cachedAvatar) {
    return cachedAvatar;
  }

  const { data: face, error: faceErr } = await db
    .from('faces')
    .select('id, media_id, bbox, is_stale, media!inner(status)')
    .eq('id', person.representative_face_id)
    .eq('user_id', userId)
    .eq('is_stale', false)
    .eq('media.status', 'active')
    .maybeSingle();

  if (faceErr || !face || !face.bbox) {
    throw new AppError('Representative face not available.', 404, 'AVATAR_NOT_FOUND');
  }

  let sourceBuffer = await downloadStorageObject(
    buildMediaThumbnailPath(userId, face.media_id),
    db
  ).catch(() => null);
  let usedThumbnail = Boolean(sourceBuffer);

  if (!sourceBuffer) {
    const fetched = await fetchMediaBytesForUser({ userId, mediaId: face.media_id }, { db });
    sourceBuffer = fetched.buffer;
  }

  const computeCrop = async (buf) => {
    const meta = await sharp(buf).rotate().metadata();
    const imgW = meta.width || 300;
    const imgH = meta.height || 300;

    const bw = face.bbox.x2 - face.bbox.x1;
    const bh = face.bbox.y2 - face.bbox.y1;
    const padX = bw * 0.35;
    const padY = bh * 0.35;

    const x1 = Math.max(0, face.bbox.x1 - padX);
    const y1 = Math.max(0, face.bbox.y1 - padY);
    const x2 = Math.min(1, face.bbox.x2 + padX);
    const y2 = Math.min(1, face.bbox.y2 + padY);

    const left = Math.max(0, Math.floor(x1 * imgW));
    const top = Math.max(0, Math.floor(y1 * imgH));
    const width = Math.max(1, Math.min(imgW - left, Math.ceil((x2 - x1) * imgW)));
    const height = Math.max(1, Math.min(imgH - top, Math.ceil((y2 - y1) * imgH)));
    return { left, top, width, height };
  };

  let crop = await computeCrop(sourceBuffer);

  if (usedThumbnail && Math.min(crop.width, crop.height) < 80) {
    try {
      const fetched = await fetchMediaBytesForUser({ userId, mediaId: face.media_id }, { db });
      if (fetched?.buffer) {
        sourceBuffer = fetched.buffer;
        crop = await computeCrop(sourceBuffer);
      }
    } catch {
      // Keep thumbnail crop if full-resolution fetch is unavailable.
    }
  }

  const avatarBuf = await sharp(sourceBuffer)
    .rotate()
    .extract(crop)
    .resize(256, 256, { fit: 'cover', kernel: 'lanczos3' })
    .sharpen({ sigma: 0.6 })
    .webp({ quality: 86 })
    .toBuffer();

  await uploadStorageObject(avatarPath, avatarBuf, db).catch(() => {});
  return avatarBuf;
}

export async function consolidateDuplicatePeople(
  { userId, dryRun = true },
  db = supabaseAdmin
) {
  const { highThreshold } = getMatchingThresholds();
  const { data: people, error: peopleErr } = await db
    .from('people')
    .select('id, name, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });

  if (peopleErr) throw new AppError('Failed to load people for consolidation.', 500, 'DB_ERROR');
  if (!people || people.length < 2) {
    return { dryRun, suggestions: [], mergedCount: 0 };
  }

  const { data: faces, error: facesErr } = await db
    .from('faces')
    .select('person_id, embedding')
    .eq('user_id', userId)
    .not('person_id', 'is', null)
    .eq('is_stale', false);

  if (facesErr) throw new AppError('Failed to load face embeddings.', 500, 'DB_ERROR');

  const exemplars = new Map();
  for (const f of faces || []) {
    if (!exemplars.has(f.person_id)) exemplars.set(f.person_id, []);
    const list = exemplars.get(f.person_id);
    if (list.length < 5) list.push(f.embedding);
  }

  const suggestions = [];
  const consumed = new Set();

  for (let i = 0; i < people.length; i += 1) {
    const target = people[i];
    if (consumed.has(target.id)) continue;
    const targetEmbs = exemplars.get(target.id) || [];
    if (targetEmbs.length === 0) continue;

    for (let j = i + 1; j < people.length; j += 1) {
      const candidate = people[j];
      if (consumed.has(candidate.id)) continue;
      // Never auto-merge two differently named people
      if (target.name && candidate.name && target.name !== candidate.name) continue;
      const candEmbs = exemplars.get(candidate.id) || [];
      if (candEmbs.length === 0) continue;

      let bestSim = -1;
      for (const te of targetEmbs) {
        for (const ce of candEmbs) {
          const sim = cosineSimilarity(te, ce);
          if (sim > bestSim) bestSim = sim;
        }
      }

      if (bestSim >= highThreshold) {
        const dest = !target.name && candidate.name ? candidate : target;
        const src = dest.id === target.id ? candidate : target;
        suggestions.push({
          sourcePersonId: src.id,
          destinationPersonId: dest.id,
          similarity: Number(bestSim.toFixed(4)),
        });
        consumed.add(src.id);
      }
    }
  }

  let mergedCount = 0;
  if (!dryRun) {
    for (const s of suggestions) {
      await mergeUserPeople(
        { userId, sourcePersonId: s.sourcePersonId, destinationPersonId: s.destinationPersonId },
        db
      );
      mergedCount += 1;
    }
  }

  return { dryRun, suggestions, mergedCount };
}
