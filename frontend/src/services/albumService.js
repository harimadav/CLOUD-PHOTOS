import { apiClient } from './apiClient';

export async function fetchAlbums({ signal } = {}) {
  const res = await apiClient.get('/api/albums', { signal });
  return res?.data?.albums || [];
}

export async function createAlbum({ name, description }) {
  const res = await apiClient.post('/api/albums', {
    name,
    description: description || null,
  });
  return res?.data?.album || null;
}

export async function fetchAlbumById(albumId, { signal } = {}) {
  const res = await apiClient.get(`/api/albums/${albumId}`, { signal });
  return res?.data || { album: null, items: [] };
}

export async function addMediaToAlbum(albumId, mediaIds) {
  const res = await apiClient.post(`/api/albums/${albumId}/media`, { mediaIds });
  return res?.data || { addedCount: 0, skippedCount: 0, invalidIds: [] };
}

export async function removeMediaFromAlbum(albumId, mediaId) {
  const res = await apiClient.delete(`/api/albums/${albumId}/media/${mediaId}`);
  return res?.data || { removed: true };
}

export async function updateAlbum(albumId, { name, description }) {
  const res = await apiClient.patch(`/api/albums/${albumId}`, {
    name,
    description: description || null,
  });
  return res?.data?.album || null;
}

export async function deleteAlbum(albumId) {
  const res = await apiClient.delete(`/api/albums/${albumId}`);
  return res?.data || { deleted: true };
}
