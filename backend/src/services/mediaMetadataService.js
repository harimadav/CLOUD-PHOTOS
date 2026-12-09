import { supabaseAdmin } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { deleteTelegramMessage } from '../integrations/telegram/telegramDeletionService.js';
import { thumbnailCache } from './thumbnailCache.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_MEDIA_TYPES = new Set(['photo', 'video']);
const ALLOWED_LIST_STATUSES = new Set(['active', 'trashed']);
const TRASH_RETENTION_MS = 48 * 60 * 60 * 1000;
const MAX_SEARCH_LENGTH = 100;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export function escapeLikePattern(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

export function serializeMediaItem(row) {
  if (!row) return null;
  return {
    id: row.id,
    file_name: row.file_name,
    media_type: row.media_type,
    mime_type: row.mime_type,
    file_size: row.file_size,
    file_extension: row.file_extension,
    is_favorite: row.is_favorite,
    status: row.status,
    trashed_at: row.trashed_at ?? null,
    purge_at: row.purge_at ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function parseListQuery(query = {}) {
  let limit = DEFAULT_LIMIT;
  if (query.limit !== undefined) {
    const parsed = Number(query.limit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
      throw new AppError(`limit must be an integer between 1 and ${MAX_LIMIT}.`, 400, 'INVALID_PAGINATION');
    }
    limit = parsed;
  }

  let mediaType = null;
  if (query.mediaType !== undefined && query.mediaType !== '') {
    const normalized = String(query.mediaType).toLowerCase();
    if (!ALLOWED_MEDIA_TYPES.has(normalized)) {
      throw new AppError('mediaType must be photo or video.', 400, 'INVALID_MEDIA_TYPE');
    }
    mediaType = normalized;
  }

  let cursor = null;
  if (query.cursor !== undefined && query.cursor !== '') {
    const parts = String(query.cursor).split('|');
    if (parts.length !== 2 || !UUID_REGEX.test(parts[1]) || Number.isNaN(Date.parse(parts[0]))) {
      throw new AppError('Invalid pagination cursor.', 400, 'INVALID_PAGINATION');
    }
    cursor = { createdAt: parts[0], id: parts[1] };
  }

  const favoriteOnly = query.favorite === 'true' || query.favorite === true;

  let status = 'active';
  if (query.status !== undefined && query.status !== '') {
    const normalizedStatus = String(query.status).toLowerCase();
    if (!ALLOWED_LIST_STATUSES.has(normalizedStatus)) {
      throw new AppError('status must be active or trashed.', 400, 'INVALID_STATUS');
    }
    status = normalizedStatus;
  }

  let search = null;
  if (query.search !== undefined && query.search !== null) {
    if (typeof query.search !== 'string') {
      throw new AppError('search must be a string.', 400, 'INVALID_SEARCH_QUERY');
    }
    const trimmed = query.search.trim();
    if (trimmed.length > MAX_SEARCH_LENGTH) {
      throw new AppError(
        `search must be at most ${MAX_SEARCH_LENGTH} characters.`,
        400,
        'INVALID_SEARCH_QUERY'
      );
    }
    search = trimmed || null;
  }

  let year = null;
  let month = null;
  let day = null;
  let tzOffsetMinutes = 0;

  if (query.year !== undefined && query.year !== '') {
    const parsedYear = Number(query.year);
    if (!Number.isInteger(parsedYear) || parsedYear < 1970 || parsedYear > 2100) {
      throw new AppError('year must be an integer between 1970 and 2100.', 400, 'INVALID_DATE_FILTER');
    }
    year = parsedYear;
  }

  if (query.month !== undefined && query.month !== '') {
    if (year === null) {
      throw new AppError('year is required when filtering by month.', 400, 'INVALID_DATE_FILTER');
    }
    const parsedMonth = Number(query.month);
    if (!Number.isInteger(parsedMonth) || parsedMonth < 1 || parsedMonth > 12) {
      throw new AppError('month must be an integer between 1 and 12.', 400, 'INVALID_DATE_FILTER');
    }
    month = parsedMonth;
  }

  if (query.day !== undefined && query.day !== '') {
    if (year === null || month === null) {
      throw new AppError('year and month are required when filtering by day.', 400, 'INVALID_DATE_FILTER');
    }
    const parsedDay = Number(query.day);
    const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (!Number.isInteger(parsedDay) || parsedDay < 1 || parsedDay > maxDay) {
      throw new AppError(`day must be between 1 and ${maxDay} for ${year}-${month}.`, 400, 'INVALID_DATE_FILTER');
    }
    day = parsedDay;
  }

  if (query.tzOffsetMinutes !== undefined && query.tzOffsetMinutes !== '') {
    const parsedOffset = Number(query.tzOffsetMinutes);
    if (!Number.isInteger(parsedOffset) || parsedOffset < -840 || parsedOffset > 840) {
      throw new AppError('tzOffsetMinutes must be an integer between -840 and 840.', 400, 'INVALID_DATE_FILTER');
    }
    tzOffsetMinutes = parsedOffset;
  }

  return { limit, mediaType, cursor, favoriteOnly, status, search, year, month, day, tzOffsetMinutes };
}

export async function listUserMedia(
  {
    userId,
    limit,
    mediaType,
    cursor,
    favoriteOnly = false,
    status = 'active',
    search = null,
    year = null,
    month = null,
    day = null,
    tzOffsetMinutes = 0,
  },
  db = supabaseAdmin
) {
  let q = db
    .from('media')
    .select(
      'id, file_name, media_type, mime_type, file_size, file_extension, is_favorite, status, trashed_at, purge_at, created_at, updated_at'
    )
    .eq('user_id', userId)
    .eq('status', status)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit + 1);

  if (favoriteOnly) {
    q = q.eq('is_favorite', true);
  }
  if (search) {
    q = q.ilike('file_name', `%${escapeLikePattern(search)}%`);
  }
  if (year !== null) {
    const offsetMs = tzOffsetMinutes * 60 * 1000;
    let startDate;
    let endDate;
    if (month !== null && day !== null) {
      startDate = new Date(Date.UTC(year, month - 1, day, 0, 0, 0) + offsetMs);
      endDate = new Date(Date.UTC(year, month - 1, day + 1, 0, 0, 0) + offsetMs);
    } else if (month !== null) {
      startDate = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0) + offsetMs);
      endDate = new Date(Date.UTC(year, month, 1, 0, 0, 0) + offsetMs);
    } else {
      startDate = new Date(Date.UTC(year, 0, 1, 0, 0, 0) + offsetMs);
      endDate = new Date(Date.UTC(year + 1, 0, 1, 0, 0, 0) + offsetMs);
    }
    q = q.gte('created_at', startDate.toISOString()).lt('created_at', endDate.toISOString());
  }

  if (mediaType) {
    q = q.eq('media_type', mediaType);
  }

  if (cursor) {
    q = q.or(`created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`);
  }

  const { data, error } = await q;
  if (error) {
    throw new AppError('Failed to retrieve media list.', 500, 'DB_ERROR');
  }

  const rows = data || [];
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows[pageRows.length - 1];
  const nextCursor = hasMore && last ? `${last.created_at}|${last.id}` : null;

  return {
    items: pageRows.map(serializeMediaItem),
    pagination: {
      limit,
      hasMore,
      nextCursor,
    },
  };
}

export async function getUserMediaById({ userId, mediaId }, db = supabaseAdmin) {
  if (!UUID_REGEX.test(String(mediaId || ''))) {
    throw new AppError('Invalid media ID.', 400, 'INVALID_MEDIA_ID');
  }

  const { data, error } = await db
    .from('media')
    .select('id, file_name, media_type, mime_type, file_size, file_extension, is_favorite, created_at, updated_at')
    .eq('id', mediaId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .maybeSingle();

  if (error) {
    throw new AppError('Failed to retrieve media metadata.', 500, 'DB_ERROR');
  }
  if (!data) {
    throw new AppError('Media not found.', 404, 'MEDIA_NOT_FOUND');
  }

  return serializeMediaItem(data);
}

export async function updateUserMediaFavorite({ userId, mediaId, isFavorite }, db = supabaseAdmin) {
  if (!UUID_REGEX.test(String(mediaId || ''))) {
    throw new AppError('Invalid media ID format.', 400, 'INVALID_MEDIA_ID');
  }
  if (typeof isFavorite !== 'boolean') {
    throw new AppError('is_favorite must be a boolean.', 400, 'INVALID_FAVORITE_VALUE');
  }

  const { data, error } = await db
    .from('media')
    .update({ is_favorite: isFavorite })
    .eq('id', mediaId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .select('id, file_name, media_type, mime_type, file_size, file_extension, is_favorite, created_at, updated_at')
    .maybeSingle();

  if (error) {
    throw new AppError('Failed to update favorite status.', 500, 'DB_ERROR');
  }

  if (!data) {
    throw new AppError('Media item not found.', 404, 'MEDIA_NOT_FOUND');
  }

  return serializeMediaItem(data);
}

export async function trashUserMedia({ userId, mediaId }, db = supabaseAdmin) {
  if (!UUID_REGEX.test(String(mediaId || ''))) {
    throw new AppError('Invalid media ID format.', 400, 'INVALID_MEDIA_ID');
  }

  const now = new Date();
  const trashedAt = now.toISOString();
  const purgeAt = new Date(now.getTime() + TRASH_RETENTION_MS).toISOString();

  const { data, error } = await db
    .from('media')
    .update({ status: 'trashed', trashed_at: trashedAt, purge_at: purgeAt })
    .eq('id', mediaId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .select(
      'id, file_name, media_type, mime_type, file_size, file_extension, is_favorite, status, trashed_at, purge_at, created_at, updated_at'
    )
    .maybeSingle();

  if (error) {
    throw new AppError('Failed to move media to Trash.', 500, 'DB_ERROR');
  }
  if (!data) {
    throw new AppError('Active media item not found.', 404, 'MEDIA_NOT_FOUND');
  }

  return serializeMediaItem(data);
}

export async function restoreUserMedia({ userId, mediaId }, db = supabaseAdmin) {
  if (!UUID_REGEX.test(String(mediaId || ''))) {
    throw new AppError('Invalid media ID format.', 400, 'INVALID_MEDIA_ID');
  }

  const { data, error } = await db
    .from('media')
    .update({ status: 'active', trashed_at: null, purge_at: null })
    .eq('id', mediaId)
    .eq('user_id', userId)
    .eq('status', 'trashed')
    .select(
      'id, file_name, media_type, mime_type, file_size, file_extension, is_favorite, status, trashed_at, purge_at, created_at, updated_at'
    )
    .maybeSingle();

  if (error) {
    throw new AppError('Failed to restore media.', 500, 'DB_ERROR');
  }
  if (!data) {
    throw new AppError('Trashed media item not found.', 404, 'MEDIA_NOT_FOUND');
  }

  return serializeMediaItem(data);
}

export async function permanentlyDeleteUserMedia(
  { userId, mediaId },
  db = supabaseAdmin,
  deps = {}
) {
  if (!UUID_REGEX.test(String(mediaId || ''))) {
    throw new AppError('Invalid media ID format.', 400, 'INVALID_MEDIA_ID');
  }

  // Atomically claim trashed media for immediate permanent deletion
  let { data: claimed, error: claimError } = await db
    .from('media')
    .update({ status: 'deleting' })
    .eq('id', mediaId)
    .eq('user_id', userId)
    .eq('status', 'trashed')
    .select('id, telegram_channel_id, telegram_message_id')
    .maybeSingle();

  if (claimError) {
    throw new AppError('Failed to claim media for deletion.', 500, 'DB_ERROR');
  }

  // Allow safe retry if a previous deletion attempt left the record in 'deleting'
  if (!claimed) {
    const { data: existing, error: existingError } = await db
      .from('media')
      .select('id, status, telegram_channel_id, telegram_message_id')
      .eq('id', mediaId)
      .eq('user_id', userId)
      .maybeSingle();

    if (existingError) {
      throw new AppError('Failed to verify media deletion eligibility.', 500, 'DB_ERROR');
    }
    if (!existing) {
      throw new AppError('Trashed media item not found.', 404, 'MEDIA_NOT_FOUND');
    }
    if (existing.status !== 'deleting') {
      throw new AppError('Media item is not eligible for permanent deletion.', 409, 'INVALID_STATE');
    }
    claimed = existing;
  }

  const deleteFromTg = deps.deleteTelegramMessage || deleteTelegramMessage;
  try {
    await deleteFromTg({
      telegramChannelId: claimed.telegram_channel_id,
      telegramMessageId: claimed.telegram_message_id,
    });
  } catch (tgErr) {
    const statusCode = tgErr?.code === 'TELEGRAM_FLOOD_WAIT' ? 429 : 502;
    const appErr = new AppError(
      tgErr?.message || 'Telegram deletion failed.',
      statusCode,
      tgErr?.code || 'TELEGRAM_DELETE_FAILED'
    );
    appErr.retryAfterSeconds = tgErr?.retryAfterSeconds || null;
    throw appErr;
  }

  const { error: assocError } = await db.from('album_media').delete().eq('media_id', mediaId);
  if (assocError) {
    throw new AppError('Failed to remove album associations.', 500, 'DB_ERROR');
  }

  const { error: deleteError } = await db
    .from('media')
    .delete()
    .eq('id', mediaId)
    .eq('user_id', userId);

  if (deleteError) {
    throw new AppError('Failed to delete media record.', 500, 'DB_ERROR');
  }

  thumbnailCache.invalidate(userId, mediaId);
  return { deleted: true, id: mediaId };
}

const MAX_BULK_BATCH_SIZE = 50;

function normalizeBulkMediaIds(mediaIds) {
  if (!Array.isArray(mediaIds) || mediaIds.length === 0) {
    throw new AppError('mediaIds must be a non-empty array.', 400, 'INVALID_MEDIA_IDS');
  }
  if (mediaIds.length > MAX_BULK_BATCH_SIZE) {
    throw new AppError(
      `Cannot process more than ${MAX_BULK_BATCH_SIZE} media items per request.`,
      400,
      'BATCH_LIMIT_EXCEEDED'
    );
  }
  return Array.from(new Set(mediaIds.map((id) => String(id))));
}

export async function bulkTrashUserMedia({ userId, mediaIds }, db = supabaseAdmin) {
  const uniqueIds = normalizeBulkMediaIds(mediaIds);
  const succeeded = [];
  const failed = [];

  for (const mediaId of uniqueIds) {
    try {
      await trashUserMedia({ userId, mediaId }, db);
      succeeded.push(mediaId);
    } catch (err) {
      failed.push({
        mediaId,
        code: err?.code || 'TRASH_FAILED',
        message: err?.message || 'Failed to move item to Trash.',
      });
    }
  }

  return {
    summary: {
      requested: uniqueIds.length,
      succeeded: succeeded.length,
      failed: failed.length,
    },
    succeeded,
    failed,
  };
}

export async function bulkRestoreUserMedia({ userId, mediaIds }, db = supabaseAdmin) {
  const uniqueIds = normalizeBulkMediaIds(mediaIds);
  const succeeded = [];
  const failed = [];

  for (const mediaId of uniqueIds) {
    try {
      await restoreUserMedia({ userId, mediaId }, db);
      succeeded.push(mediaId);
    } catch (err) {
      failed.push({
        mediaId,
        code: err?.code || 'RESTORE_FAILED',
        message: err?.message || 'Failed to restore item.',
      });
    }
  }

  return {
    summary: {
      requested: uniqueIds.length,
      succeeded: succeeded.length,
      failed: failed.length,
    },
    succeeded,
    failed,
  };
}

export async function bulkDeleteUserMedia({ userId, mediaIds }, db = supabaseAdmin, deps = {}) {
  const uniqueIds = normalizeBulkMediaIds(mediaIds);
  const succeeded = [];
  const failed = [];

  for (const mediaId of uniqueIds) {
    try {
      await permanentlyDeleteUserMedia({ userId, mediaId }, db, deps);
      succeeded.push(mediaId);
    } catch (err) {
      failed.push({
        mediaId,
        code: err?.code || 'DELETE_FAILED',
        message: err?.message || 'Failed to permanently delete item.',
      });
    }
  }

  return {
    summary: {
      requested: uniqueIds.length,
      succeeded: succeeded.length,
      failed: failed.length,
    },
    succeeded,
    failed,
  };
}
