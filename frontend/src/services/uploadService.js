import { supabase } from './supabaseClient';

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/$/, '');

export const MAX_UPLOAD_BYTES = 52_428_800; // 50 MiB

export const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

export function validateUploadFile(file) {
  if (!file) return 'No file selected.';
  if (file.size === 0) return 'File is empty (0 bytes).';
  if (file.size > MAX_UPLOAD_BYTES) return 'File exceeds the 50 MiB maximum limit.';
  const mime = String(file.type || '').toLowerCase();
  if (!ALLOWED_UPLOAD_MIMES.has(mime)) {
    return `Unsupported file type (${mime || 'unknown'}).`;
  }
  return null;
}

async function getValidAccessToken() {
  const { data: sessionData } = await supabase.auth.getSession();
  let session = sessionData?.session;

  const expiresAtMs = session?.expires_at ? session.expires_at * 1000 : 0;
  if (!session?.access_token || (expiresAtMs && expiresAtMs <= Date.now() + 60_000)) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    session = refreshed?.session || session;
  }

  return session?.access_token || null;
}

export async function uploadChunkedFile({ file, idempotencyKey, onProgress, onStageChange }) {
  const accessToken = await getValidAccessToken();
  if (!accessToken) {
    const err = new Error('Authentication required. Please sign in again.');
    err.code = 'NO_SESSION';
    throw err;
  }

  const chunkSize = 5 * 1024 * 1024;
  if (typeof onStageChange === 'function') onStageChange('initializing');

  const initRes = await fetch(`${API_BASE_URL}/api/media/upload/init`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      fileSize: file.size,
      chunkSize,
    }),
  });
  const initJson = await initRes.json();
  if (!initRes.ok) {
    throw new Error(initJson?.error?.message || 'Failed to initialize chunked upload.');
  }
  const { uploadId, totalChunks, receivedChunks = [] } = initJson.data;
  if (initJson.data.status === 'completed') {
    if (typeof onProgress === 'function') onProgress(100);
    return initJson.data;
  }

  const receivedSet = new Set(receivedChunks);
  if (typeof onStageChange === 'function') onStageChange('uploading');

  for (let idx = 0; idx < totalChunks; idx += 1) {
    if (receivedSet.has(idx)) continue;
    const start = idx * chunkSize;
    const end = Math.min(file.size, start + chunkSize);
    const blob = file.slice(start, end);

    let uploaded = false;
    for (let attempt = 0; attempt < 3 && !uploaded; attempt += 1) {
      const res = await fetch(`${API_BASE_URL}/api/media/upload/${uploadId}/chunk`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/octet-stream',
          'X-Chunk-Index': String(idx),
        },
        body: blob,
      });
      if (res.ok) uploaded = true;
      else if (res.status === 429 && attempt < 2) {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      } else if (attempt === 2) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error?.message || `Chunk ${idx} upload failed.`);
      }
    }
    if (typeof onProgress === 'function') {
      onProgress(Math.round(((idx + 1) / totalChunks) * 90));
    }
  }

  if (typeof onStageChange === 'function') onStageChange('finalizing');
  const completeRes = await fetch(`${API_BASE_URL}/api/media/upload/${uploadId}/complete`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const completeJson = await completeRes.json();
  if (!completeRes.ok) {
    throw new Error(completeJson?.error?.message || 'Failed to finalize chunked upload.');
  }
  if (typeof onProgress === 'function') onProgress(100);
  return completeJson.data;
}

export async function uploadSingleFile({ file, idempotencyKey, onProgress, onStageChange, onXhrReady }) {
  if (file && file.size > MAX_UPLOAD_BYTES) {
    return uploadChunkedFile({ file, idempotencyKey, onProgress, onStageChange });
  }
  const accessToken = await getValidAccessToken();

  if (!accessToken) {
    const err = new Error('Authentication required. Please sign in again.');
    err.code = 'NO_SESSION';
    throw err;
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    if (typeof onXhrReady === 'function') onXhrReady(xhr);

    xhr.open('POST', `${API_BASE_URL}/api/media/upload`);
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader('X-Idempotency-Key', idempotencyKey);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') {
        const percent = Math.min(100, Math.round((event.loaded / event.total) * 100));
        onProgress({ loaded: event.loaded, total: event.total, percent });
        if (event.loaded >= event.total && typeof onStageChange === 'function') {
          onStageChange('storing');
        }
      }
    };

    xhr.onload = () => {
      let payload = null;
      try {
        payload = JSON.parse(xhr.responseText || '{}');
      } catch {
        payload = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload?.data || payload);
        return;
      }

      const err = new Error(payload?.error?.message || `Upload failed (HTTP ${xhr.status}).`);
      err.status = xhr.status;
      err.code = payload?.error?.code || 'UPLOAD_FAILED';
      reject(err);
    };

    xhr.onerror = () => {
      const err = new Error('Network error during upload.');
      err.code = 'NETWORK_ERROR';
      reject(err);
    };

    xhr.onabort = () => {
      const err = new Error('Upload cancelled.');
      err.code = 'ABORTED';
      reject(err);
    };

    const formData = new FormData();
    formData.append('file', file);
    xhr.send(formData);
  });
}
