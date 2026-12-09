import { supabase } from './supabaseClient';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, status = 500, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request(method, path, { body, signal, headers = {} } = {}) {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;

  if (!accessToken) {
    throw new ApiError('No active authentication session.', 401, 'NO_SESSION');
  }

  const requestHeaders = {
    Accept: 'application/json',
    Authorization: `Bearer ${accessToken}`,
    ...headers,
  };

  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new ApiError('Request was cancelled.', 0, 'ABORTED');
    }
    throw new ApiError('Network error. Unable to reach the server.', 0, 'NETWORK_ERROR');
  }

  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    payload = await response.json().catch(() => null);
  }

  if (!response.ok) {
    const errCode = payload?.error?.code || 'API_ERROR';
    const errMsg = payload?.error?.message || `Request failed with status ${response.status}`;

    if (response.status === 401) {
      const { error: userErr } = await supabase.auth.getUser();
      if (userErr) {
        throw new ApiError('Your session has expired. Please sign in again.', 401, 'SESSION_EXPIRED');
      }
      throw new ApiError(errMsg, 401, errCode);
    }

    if (response.status === 403) {
      throw new ApiError(errMsg || 'You do not have permission to perform this action.', 403, 'FORBIDDEN');
    }

    throw new ApiError(errMsg, response.status, errCode);
  }

  return payload;
}

export const apiClient = {
  get: (path, options) => request('GET', path, options),
  post: (path, body, options) => request('POST', path, { ...options, body }),
  put: (path, body, options) => request('PUT', path, { ...options, body }),
  patch: (path, body, options) => request('PATCH', path, { ...options, body }),
  delete: (path, options) => request('DELETE', path, options),
};
