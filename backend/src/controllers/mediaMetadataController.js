import { sendSuccess } from '../utils/apiResponse.js';
import {
  parseListQuery,
  listUserMedia,
  getUserMediaById,
  updateUserMediaFavorite,
  trashUserMedia,
  restoreUserMedia,
  permanentlyDeleteUserMedia,
  bulkTrashUserMedia,
  bulkRestoreUserMedia,
  bulkDeleteUserMedia,
} from '../services/mediaMetadataService.js';

export async function listMedia(req, res, next) {
  try {
    const { limit, mediaType, cursor, favoriteOnly, status, search, year, month, day, tzOffsetMinutes } =
      parseListQuery(req.query);
    const result = await listUserMedia({
      userId: req.user.id,
      limit,
      mediaType,
      cursor,
      favoriteOnly,
      status,
      search,
      year,
      month,
      day,
      tzOffsetMinutes,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function getMediaById(req, res, next) {
  try {
    const item = await getUserMediaById({
      userId: req.user.id,
      mediaId: req.params.id,
    });
    return sendSuccess(res, { item }, 200);
  } catch (err) {
    return next(err);
  }
}

export async function toggleFavorite(req, res, next) {
  try {
    const item = await updateUserMediaFavorite({
      userId: req.user.id,
      mediaId: req.params.id,
      isFavorite: req.body?.is_favorite,
    });
    return sendSuccess(res, { item }, 200);
  } catch (err) {
    return next(err);
  }
}

export async function trashMedia(req, res, next) {
  try {
    const item = await trashUserMedia({
      userId: req.user.id,
      mediaId: req.params.id,
    });
    return sendSuccess(res, { item }, 200);
  } catch (err) {
    return next(err);
  }
}

export async function restoreMedia(req, res, next) {
  try {
    const item = await restoreUserMedia({
      userId: req.user.id,
      mediaId: req.params.id,
    });
    return sendSuccess(res, { item }, 200);
  } catch (err) {
    return next(err);
  }
}

export async function deleteMedia(req, res, next) {
  try {
    const result = await permanentlyDeleteUserMedia({
      userId: req.user.id,
      mediaId: req.params.id,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    if (err?.code === 'TELEGRAM_FLOOD_WAIT' && err?.retryAfterSeconds) {
      res.setHeader('Retry-After', String(err.retryAfterSeconds));
    }
    return next(err);
  }
}

export async function bulkTrashMedia(req, res, next) {
  try {
    const result = await bulkTrashUserMedia({
      userId: req.user.id,
      mediaIds: req.body?.mediaIds,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function bulkRestoreMedia(req, res, next) {
  try {
    const result = await bulkRestoreUserMedia({
      userId: req.user.id,
      mediaIds: req.body?.mediaIds,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function bulkDeleteMedia(req, res, next) {
  try {
    const result = await bulkDeleteUserMedia({
      userId: req.user.id,
      mediaIds: req.body?.mediaIds,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}
