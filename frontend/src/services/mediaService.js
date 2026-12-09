import { apiClient } from './apiClient';
import { supabase } from './supabaseClient';
import { enqueueThumbnailFetch } from '../utils/thumbnailQueue';

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/$/, '');

const MAX_THUMBNAIL_ENTRIES = 100;
const MAX_CONTENT_ENTRIES = 30;
const MAX_CONTENT_ENTRY_BYTES = 10 * 1024 * 1024; // 10 MiB
const MAX_CONTENT_TOTAL_BYTES = 50 * 1024 * 1024; // 50 MiB

const thumbnailBlobCache = new Map();
const thumbnailInFlight = new Map();
const thumbnailFailedCache = new Set();
let thumbnailFloodWaitUntil = 0;

const contentBlobCache = new Map();
let contentTotalBytes = 0;

function setBoundedThumbnailCache(key, blob) {
  if (thumbnailBlobCache.size >= MAX_THUMBNAIL_ENTRIES) {
    const oldest = thumbnailBlobCache.keys().next().value;
    thumbnailBlobCache.delete(oldest);
  }
  thumbnailBlobCache.set(key, blob);
}

function setBoundedContentCache(key, blob, mimeType) {
  const size = blob?.size || 0;
  if (size <= 0 || size > MAX_CONTENT_ENTRY_BYTES) return;

  if (contentBlobCache.has(key)) {
    contentTotalBytes -= contentBlobCache.get(key).size;
    contentBlobCache.delete(key);
  }

  while (
    contentBlobCache.size > 0 &&
    (contentBlobCache.size >= MAX_CONTENT_ENTRIES || contentTotalBytes + size > MAX_CONTENT_TOTAL_BYTES)
  ) {
    const oldestKey = contentBlobCache.keys().next().value;
    contentTotalBytes -= contentBlobCache.get(oldestKey).size;
    contentBlobCache.delete(oldestKey);
  }

  contentBlobCache.set(key, { blob, mimeType, size });
  contentTotalBytes += size;
}

export function clearMediaBlobCaches() {
  thumbnailBlobCache.clear();
  thumbnailFailedCache.clear();
  contentBlobCache.clear();
  contentTotalBytes = 0;
}

export function invalidateMediaBlobCache(mediaId) {
  for (const key of thumbnailBlobCache.keys()) {
    if (key.endsWith(`:${mediaId}`)) thumbnailBlobCache.delete(key);
  }
  for (const key of thumbnailFailedCache.keys()) {
    if (key.endsWith(`:${mediaId}`)) thumbnailFailedCache.delete(key);
  }
  for (const key of contentBlobCache.keys()) {
    if (key.endsWith(`:${mediaId}`)) {
      contentTotalBytes -= contentBlobCache.get(key).size;
      contentBlobCache.delete(key);
    }
  }
}

export async function fetchMediaList({
  limit = 50,
  cursor = null,
  mediaType = null,
  favorite = false,
  status = null,
  search = null,
  year = null,
  month = null,
  day = null,
  signal,
} = {}) {
  const params = new URLSearchParams();
  if (limit) params.set('limit', String(limit));
  if (cursor) params.set('cursor', cursor);
  if (mediaType) params.set('mediaType', mediaType);
  if (favorite) params.set('favorite', 'true');
  if (status) params.set('status', status);
  if (search) params.set('search', search);
  if (year) {
    params.set('year', String(year));
    params.set('tzOffsetMinutes', String(new Date().getTimezoneOffset()));
  }
  if (month) params.set('month', String(month));
  if (day) params.set('day', String(day));

  const query = params.toString();
  const res = await apiClient.get(`/api/media${query ? `?${query}` : ''}`, { signal });
  return res?.data || { items: [], pagination: { limit, hasMore: false, nextCursor: null } };
}

export async function updateMediaFavorite(mediaId, isFavorite) {
  const res = await apiClient.patch(`/api/media/${mediaId}/favorite`, {
    is_favorite: Boolean(isFavorite),
  });
  return res?.data?.item || null;
}

export async function fetchAuthenticatedThumbnailBlobUrl(mediaId, signal) {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  const userId = sessionData?.session?.user?.id || 'anon';
  if (!accessToken) return null;

  const cacheKey = `${userId}:${mediaId}`;
  if (thumbnailBlobCache.has(cacheKey)) {
    return URL.createObjectURL(thumbnailBlobCache.get(cacheKey));
  }

  if (thumbnailFailedCache.has(cacheKey) || Date.now() < thumbnailFloodWaitUntil) {
    return null;
  }

  let fetchPromise = thumbnailInFlight.get(cacheKey);
  if (!fetchPromise) {
    fetchPromise = enqueueThumbnailFetch(async () => {
      if (Date.now() < thumbnailFloodWaitUntil) return null;
      const response = await fetch(`${API_BASE_URL}/api/media/${mediaId}/thumbnail`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) {
        if (response.status === 404 || response.status === 410) {
          thumbnailFailedCache.add(cacheKey);
        } else if (response.status === 429) {
          const retryAfter = Number(response.headers.get('Retry-After') || 60);
          thumbnailFloodWaitUntil = Date.now() + Math.min(Math.max(retryAfter, 5), 900) * 1000;
        }
        return null;
      }
      const blob = await response.blob();
      setBoundedThumbnailCache(cacheKey, blob);
      return blob;
    }).finally(() => {
      thumbnailInFlight.delete(cacheKey);
    });
    thumbnailInFlight.set(cacheKey, fetchPromise);
  }

  const blob = await fetchPromise;
  if (!blob || signal?.aborted) return null;
  return URL.createObjectURL(blob);
}

export async function fetchAuthenticatedContentBlobUrl(mediaId, signal) {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  const userId = sessionData?.session?.user?.id || 'anon';
  if (!accessToken) {
    const err = new Error('Authentication required.');
    err.status = 401;
    throw err;
  }

  const cacheKey = `${userId}:${mediaId}`;
  if (contentBlobCache.has(cacheKey)) {
    const cached = contentBlobCache.get(cacheKey);
    return {
      blobUrl: URL.createObjectURL(cached.blob),
      mimeType: cached.mimeType,
    };
  }

  const response = await fetch(`${API_BASE_URL}/api/media/${mediaId}/content`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  });

  if (!response.ok) {
    const retryAfter = response.headers.get('retry-after');
    let message = 'Failed to load media content.';
    try {
      const json = await response.json();
      if (json?.error?.message) message = json.error.message;
    } catch {
      // ignore non-JSON error body
    }
    const err = new Error(
      response.status === 429 && retryAfter
        ? `${message} Please wait ${retryAfter}s before retrying.`
        : message
    );
    err.status = response.status;
    err.retryAfter = retryAfter ? Number(retryAfter) : null;
    throw err;
  }

  const blob = await response.blob();
  const mimeType = response.headers.get('content-type') || blob.type || '';
  setBoundedContentCache(cacheKey, blob, mimeType);
  return {
    blobUrl: URL.createObjectURL(blob),
    mimeType,
  };
}

export async function getAuthenticatedVideoStreamUrl(mediaId, signal) {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (!accessToken) {
    const err = new Error('Authentication required.');
    err.status = 401;
    throw err;
  }

  const response = await fetch(`${API_BASE_URL}/api/media/${mediaId}/stream-session`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    credentials: 'include',
    signal,
  });

  if (!response.ok) {
    let message = 'Failed to initialize video stream session.';
    try {
      const json = await response.json();
      if (json?.error?.message) message = json.error.message;
    } catch {
      // ignore non-JSON error body
    }
    const err = new Error(message);
    err.status = response.status;
    throw err;
  }

  return `${API_BASE_URL}/api/media/${mediaId}/content`;
}

export async function downloadOriginalMedia(mediaId, fallbackFilename = 'download', signal) {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (!accessToken) {
    const err = new Error('Authentication required.');
    err.status = 401;
    throw err;
  }

  const response = await fetch(`${API_BASE_URL}/api/media/${mediaId}/download`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  });

  if (!response.ok) {
    const retryAfter = response.headers.get('retry-after');
    let message = 'Failed to download media.';
    try {
      const json = await response.json();
      if (json?.error?.message) message = json.error.message;
    } catch {
      // ignore non-JSON error body
    }
    const err = new Error(
      response.status === 429 && retryAfter
        ? `${message} Please wait ${retryAfter}s before retrying.`
        : message
    );
    err.status = response.status;
    err.retryAfter = retryAfter ? Number(retryAfter) : null;
    throw err;
  }

  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const filename = match?.[1] || fallbackFilename || 'download';

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

function getWeekStartMonday(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0=Sun, 1=Mon, ...
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

function formatWeekRangeLabel(monday) {
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const sameYear = monday.getFullYear() === sunday.getFullYear();
  const startStr = monday.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  const endStr = sunday.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return `${startStr} – ${endStr}`;
}

export function groupMediaByDate(items = [], timeline = 'Day') {
  const groups = new Map();
  const sorted = [...items].sort((a, b) => {
    const ta = a?.created_at ? new Date(a.created_at).getTime() : 0;
    const tb = b?.created_at ? new Date(b.created_at).getTime() : 0;
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
  });

  for (const item of sorted) {
    const date = item?.created_at ? new Date(item.created_at) : null;
    const isValid = date && !Number.isNaN(date.getTime());

    let key = 'unknown';
    let label = 'Unknown date';

    if (isValid) {
      const y = date.getFullYear();
      const m = date.getMonth();
      const d = date.getDate();

      if (timeline === 'Year') {
        key = `${y}`;
        label = `${y}`;
      } else if (timeline === 'Month') {
        key = `${y}-${String(m + 1).padStart(2, '0')}`;
        label = date.toLocaleDateString(undefined, { year: 'numeric', month: 'long' });
      } else if (timeline === 'Week') {
        const monday = getWeekStartMonday(date);
        key = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(
          monday.getDate()
        ).padStart(2, '0')}`;
        label = formatWeekRangeLabel(monday);
      } else {
        key = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        label = date.toLocaleDateString(undefined, {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        });
      }
    }

    if (!groups.has(key)) {
      groups.set(key, { label, items: [] });
    }
    groups.get(key).items.push(item);
  }

  return Array.from(groups.values());
}

export async function trashMedia(mediaId) {
  const res = await apiClient.post(`/api/media/${mediaId}/trash`, {});
  return res?.data?.item || null;
}

export async function restoreMedia(mediaId) {
  const res = await apiClient.post(`/api/media/${mediaId}/restore`, {});
  return res?.data?.item || null;
}

export async function deleteMediaPermanently(mediaId) {
  const res = await apiClient.delete(`/api/media/${mediaId}`);
  invalidateMediaBlobCache(mediaId);
  return res?.data || { deleted: true, id: mediaId };
}

export async function bulkTrashMedia(mediaIds) {
  const res = await apiClient.post('/api/media/bulk/trash', { mediaIds });
  return res?.data || { summary: { requested: 0, succeeded: 0, failed: 0 }, succeeded: [], failed: [] };
}

export async function bulkRestoreMedia(mediaIds) {
  const res = await apiClient.post('/api/media/bulk/restore', { mediaIds });
  return res?.data || { summary: { requested: 0, succeeded: 0, failed: 0 }, succeeded: [], failed: [] };
}

export async function bulkDeleteMedia(mediaIds) {
  const res = await apiClient.post('/api/media/bulk/delete', { mediaIds });
  for (const id of mediaIds || []) {
    invalidateMediaBlobCache(id);
  }
  return res?.data || { summary: { requested: 0, succeeded: 0, failed: 0 }, succeeded: [], failed: [] };
}


export async function bulkDownloadMedia(mediaIds) {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (!accessToken) {
    const err = new Error('Authentication required.');
    err.status = 401;
    throw err;
  }

  const response = await fetch(`${API_BASE_URL}/api/media/bulk/download`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ mediaIds }),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error?.message || 'Failed to download selected items.');
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cloud-photos-selection.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
