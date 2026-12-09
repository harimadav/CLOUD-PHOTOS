import { sendSuccess } from '../utils/apiResponse.js';
import {
  listUserAlbums,
  createUserAlbum,
  getUserAlbumById,
  updateUserAlbum,
  deleteUserAlbum,
  addMediaToUserAlbum,
  removeMediaFromUserAlbum,
} from '../services/albumService.js';

export async function listAlbums(req, res, next) {
  try {
    const albums = await listUserAlbums({ userId: req.user.id });
    return sendSuccess(res, { albums }, 200);
  } catch (err) {
    return next(err);
  }
}

export async function createAlbum(req, res, next) {
  try {
    const album = await createUserAlbum({
      userId: req.user.id,
      name: req.body?.name,
      description: req.body?.description,
    });
    return sendSuccess(res, { album }, 201);
  } catch (err) {
    return next(err);
  }
}

export async function getAlbumById(req, res, next) {
  try {
    const result = await getUserAlbumById({
      userId: req.user.id,
      albumId: req.params.id,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function updateAlbum(req, res, next) {
  try {
    const album = await updateUserAlbum({
      userId: req.user.id,
      albumId: req.params.id,
      name: req.body?.name,
      description: req.body?.description,
    });
    return sendSuccess(res, { album }, 200);
  } catch (err) {
    return next(err);
  }
}

export async function deleteAlbum(req, res, next) {
  try {
    const result = await deleteUserAlbum({
      userId: req.user.id,
      albumId: req.params.id,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function addAlbumMedia(req, res, next) {
  try {
    const result = await addMediaToUserAlbum({
      userId: req.user.id,
      albumId: req.params.id,
      mediaIds: req.body?.mediaIds,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function removeAlbumMedia(req, res, next) {
  try {
    const result = await removeMediaFromUserAlbum({
      userId: req.user.id,
      albumId: req.params.id,
      mediaId: req.params.mediaId,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}
