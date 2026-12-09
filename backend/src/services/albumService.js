import { supabaseAdmin } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { serializeMediaItem } from './mediaMetadataService.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ALBUM_NAME_LENGTH = 120;
const MAX_ALBUM_DESCRIPTION_LENGTH = 500;

function validateUuid(id, code = 'INVALID_ALBUM_ID', label = 'album ID') {
  if (!UUID_REGEX.test(String(id || ''))) {
    throw new AppError(`Invalid ${label} format.`, 400, code);
  }
}

function validateAlbumName(name) {
  if (typeof name !== 'string') {
    throw new AppError('Album name is required.', 400, 'INVALID_ALBUM_NAME');
  }
  const trimmed = name.trim();
  if (!trimmed) {
    throw new AppError('Album name cannot be empty.', 400, 'INVALID_ALBUM_NAME');
  }
  if (trimmed.length > MAX_ALBUM_NAME_LENGTH) {
    throw new AppError(
      `Album name must be at most ${MAX_ALBUM_NAME_LENGTH} characters.`,
      400,
      'INVALID_ALBUM_NAME'
    );
  }
  return trimmed;
}

function validateAlbumDescription(description) {
  if (description === undefined || description === null) return null;
  if (typeof description !== 'string') {
    throw new AppError('Album description must be a string.', 400, 'INVALID_ALBUM_DESCRIPTION');
  }
  const trimmed = description.trim();
  if (trimmed.length > MAX_ALBUM_DESCRIPTION_LENGTH) {
    throw new AppError(
      `Album description must be at most ${MAX_ALBUM_DESCRIPTION_LENGTH} characters.`,
      400,
      'INVALID_ALBUM_DESCRIPTION'
    );
  }
  return trimmed || null;
}

export function serializeAlbum(row, { mediaCount = 0, coverMediaId = null } = {}) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    media_count: mediaCount,
    cover_media_id: coverMediaId,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function listUserAlbums({ userId }, db = supabaseAdmin) {
  const { data: albums, error } = await db
    .from('albums')
    .select('id, name, description, created_at, updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });

  if (error) {
    throw new AppError('Failed to retrieve albums.', 500, 'DB_ERROR');
  }

  if (!albums || albums.length === 0) {
    return [];
  }

  const albumIds = albums.map((a) => a.id);
  const { data: assocRows, error: assocError } = await db
    .from('album_media')
    .select('album_id, media:media_id(id, status, created_at)')
    .in('album_id', albumIds);

  if (assocError) {
    throw new AppError('Failed to retrieve album media counts.', 500, 'DB_ERROR');
  }

  const statsMap = new Map();
  for (const row of assocRows || []) {
    if (!row?.media || row.media.status !== 'active') continue;
    const entry = statsMap.get(row.album_id) || { count: 0, coverMediaId: null };
    entry.count += 1;
    if (!entry.coverMediaId) {
      entry.coverMediaId = row.media.id;
    }
    statsMap.set(row.album_id, entry);
  }

  return albums.map((album) => {
    const stats = statsMap.get(album.id) || { count: 0, coverMediaId: null };
    return serializeAlbum(album, {
      mediaCount: stats.count,
      coverMediaId: stats.coverMediaId,
    });
  });
}

export async function createUserAlbum({ userId, name, description }, db = supabaseAdmin) {
  const cleanName = validateAlbumName(name);
  const cleanDescription = validateAlbumDescription(description);

  const { data, error } = await db
    .from('albums')
    .insert({
      user_id: userId,
      name: cleanName,
      description: cleanDescription,
    })
    .select('id, name, description, created_at, updated_at')
    .single();

  if (error) {
    throw new AppError('Failed to create album.', 500, 'DB_ERROR');
  }

  return serializeAlbum(data, { mediaCount: 0, coverMediaId: null });
}

export async function getUserAlbumById({ userId, albumId }, db = supabaseAdmin) {
  validateUuid(albumId, 'INVALID_ALBUM_ID', 'album ID');

  const { data: album, error } = await db
    .from('albums')
    .select('id, name, description, created_at, updated_at')
    .eq('id', albumId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    throw new AppError('Failed to retrieve album.', 500, 'DB_ERROR');
  }
  if (!album) {
    throw new AppError('Album not found.', 404, 'ALBUM_NOT_FOUND');
  }

  const { data: assocRows, error: mediaError } = await db
    .from('album_media')
    .select(
      'media:media_id(id, file_name, media_type, mime_type, file_size, file_extension, is_favorite, status, created_at, updated_at)'
    )
    .eq('album_id', albumId);

  if (mediaError) {
    throw new AppError('Failed to retrieve album media.', 500, 'DB_ERROR');
  }

  const items = (assocRows || [])
    .map((r) => r?.media)
    .filter((m) => m && m.status === 'active')
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map(serializeMediaItem);

  return {
    album: serializeAlbum(album, {
      mediaCount: items.length,
      coverMediaId: items[0]?.id || null,
    }),
    items,
  };
}

export async function updateUserAlbum({ userId, albumId, name, description }, db = supabaseAdmin) {
  validateUuid(albumId, 'INVALID_ALBUM_ID', 'album ID');

  const updates = {};
  if (name !== undefined) {
    updates.name = validateAlbumName(name);
  }
  if (description !== undefined) {
    updates.description = validateAlbumDescription(description);
  }

  if (Object.keys(updates).length === 0) {
    throw new AppError('No valid album fields provided for update.', 400, 'INVALID_ALBUM_UPDATE');
  }

  const { data, error } = await db
    .from('albums')
    .update(updates)
    .eq('id', albumId)
    .eq('user_id', userId)
    .select('id, name, description, created_at, updated_at')
    .maybeSingle();

  if (error) {
    throw new AppError('Failed to update album.', 500, 'DB_ERROR');
  }
  if (!data) {
    throw new AppError('Album not found.', 404, 'ALBUM_NOT_FOUND');
  }

  return serializeAlbum(data);
}

export async function deleteUserAlbum({ userId, albumId }, db = supabaseAdmin) {
  validateUuid(albumId, 'INVALID_ALBUM_ID', 'album ID');

  const { data: album, error: fetchError } = await db
    .from('albums')
    .select('id')
    .eq('id', albumId)
    .eq('user_id', userId)
    .maybeSingle();

  if (fetchError) {
    throw new AppError('Failed to verify album.', 500, 'DB_ERROR');
  }
  if (!album) {
    throw new AppError('Album not found.', 404, 'ALBUM_NOT_FOUND');
  }

  const { error: assocError } = await db.from('album_media').delete().eq('album_id', albumId);
  if (assocError) {
    throw new AppError('Failed to remove album associations.', 500, 'DB_ERROR');
  }

  const { error: deleteError } = await db
    .from('albums')
    .delete()
    .eq('id', albumId)
    .eq('user_id', userId);

  if (deleteError) {
    throw new AppError('Failed to delete album.', 500, 'DB_ERROR');
  }

  return { deleted: true, id: albumId };
}

export async function addMediaToUserAlbum({ userId, albumId, mediaIds }, db = supabaseAdmin) {
  validateUuid(albumId, 'INVALID_ALBUM_ID', 'album ID');

  if (!Array.isArray(mediaIds) || mediaIds.length === 0) {
    throw new AppError('mediaIds must be a non-empty array.', 400, 'INVALID_MEDIA_IDS');
  }

  const uniqueIds = Array.from(new Set(mediaIds.map((id) => String(id))));
  for (const id of uniqueIds) {
    validateUuid(id, 'INVALID_MEDIA_ID', 'media ID');
  }

  const { data: album, error: albumError } = await db
    .from('albums')
    .select('id')
    .eq('id', albumId)
    .eq('user_id', userId)
    .maybeSingle();

  if (albumError) {
    throw new AppError('Failed to verify album.', 500, 'DB_ERROR');
  }
  if (!album) {
    throw new AppError('Album not found.', 404, 'ALBUM_NOT_FOUND');
  }

  const { data: validMedia, error: mediaError } = await db
    .from('media')
    .select('id')
    .eq('user_id', userId)
    .eq('status', 'active')
    .in('id', uniqueIds);

  if (mediaError) {
    throw new AppError('Failed to verify media ownership.', 500, 'DB_ERROR');
  }

  const validSet = new Set((validMedia || []).map((m) => m.id));
  const invalidIds = uniqueIds.filter((id) => !validSet.has(id));
  const eligibleIds = uniqueIds.filter((id) => validSet.has(id));

  if (eligibleIds.length === 0) {
    throw new AppError('No eligible active media items found.', 404, 'MEDIA_NOT_FOUND');
  }

  const { data: existingRows, error: existingError } = await db
    .from('album_media')
    .select('media_id')
    .eq('album_id', albumId)
    .in('media_id', eligibleIds);

  if (existingError) {
    throw new AppError('Failed to check existing album media.', 500, 'DB_ERROR');
  }

  const existingSet = new Set((existingRows || []).map((r) => r.media_id));
  const toInsert = eligibleIds
    .filter((id) => !existingSet.has(id))
    .map((mediaId) => ({ album_id: albumId, media_id: mediaId }));

  if (toInsert.length > 0) {
    const { error: insertError } = await db.from('album_media').insert(toInsert);
    if (insertError) {
      throw new AppError('Failed to add media to album.', 500, 'DB_ERROR');
    }
  }

  return {
    addedCount: toInsert.length,
    skippedCount: existingSet.size,
    invalidIds,
  };
}

export async function removeMediaFromUserAlbum({ userId, albumId, mediaId }, db = supabaseAdmin) {
  validateUuid(albumId, 'INVALID_ALBUM_ID', 'album ID');
  validateUuid(mediaId, 'INVALID_MEDIA_ID', 'media ID');

  const { data: album, error: albumError } = await db
    .from('albums')
    .select('id')
    .eq('id', albumId)
    .eq('user_id', userId)
    .maybeSingle();

  if (albumError) {
    throw new AppError('Failed to verify album.', 500, 'DB_ERROR');
  }
  if (!album) {
    throw new AppError('Album not found.', 404, 'ALBUM_NOT_FOUND');
  }

  const { error: deleteError } = await db
    .from('album_media')
    .delete()
    .eq('album_id', albumId)
    .eq('media_id', mediaId);

  if (deleteError) {
    throw new AppError('Failed to remove media from album.', 500, 'DB_ERROR');
  }

  return { removed: true, albumId, mediaId };
}
