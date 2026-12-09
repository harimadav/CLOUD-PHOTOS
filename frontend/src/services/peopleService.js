import { apiClient } from './apiClient';
import { supabase } from './supabaseClient';

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/$/, '');

export async function fetchPersonAvatarBlobUrl(personId, signal) {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (!accessToken || !personId) return null;

  const response = await fetch(`${API_BASE_URL}/api/people/${personId}/avatar`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  });
  if (!response.ok) return null;
  const blob = await response.blob();
  if (signal?.aborted) return null;
  return URL.createObjectURL(blob);
}

export async function fetchPeoplePreferences() {
  const res = await apiClient.get('/api/people/preferences');
  return res?.data || { peopleEnabled: false, peopleConsentAt: null };
}

export async function updatePeoplePreferences(peopleEnabled) {
  const res = await apiClient.patch('/api/people/preferences', { peopleEnabled });
  return res?.data || { peopleEnabled: false, peopleConsentAt: null };
}

export async function startPeopleScan() {
  const res = await apiClient.post('/api/people/scan', {});
  return res?.data || { totalEligible: 0, newlyEnqueued: 0 };
}

export async function fetchPeopleScanStatus() {
  const res = await apiClient.get('/api/people/scan/status');
  return res?.data || {
    peopleEnabled: false,
    peopleConsentAt: null,
    counts: { total: 0, pending: 0, processing: 0, completed: 0, failed: 0, skipped: 0 },
  };
}

export async function fetchPeople({ limit = 50, offset = 0 } = {}) {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  const res = await apiClient.get(`/api/people?${params.toString()}`);
  return res?.data || { items: [], pagination: { limit, offset, hasMore: false } };
}

export async function fetchPersonMedia(personId, { limit = 50, offset = 0 } = {}) {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  const res = await apiClient.get(`/api/people/${personId}/media?${params.toString()}`);
  return res?.data || { person: null, items: [], pagination: { limit, offset, total: 0, hasMore: false } };
}

export async function renamePerson(personId, name) {
  const res = await apiClient.patch(`/api/people/${personId}`, { name });
  return res?.data;
}

export async function mergePeople(sourcePersonId, destinationPersonId) {
  const res = await apiClient.post('/api/people/merge', { sourcePersonId, destinationPersonId });
  return res?.data;
}

export async function splitPerson(personId, { faceIds, createNewPerson = true, newName = null }) {
  const res = await apiClient.post(`/api/people/${personId}/split`, {
    faceIds,
    createNewPerson,
    newName,
  });
  return res?.data;
}

export async function removeFaceFromPerson(personId, faceId) {
  const res = await apiClient.delete(`/api/people/${personId}/faces/${faceId}`);
  return res?.data;
}

export async function updatePersonRepresentative(personId, faceId) {
  const res = await apiClient.patch(`/api/people/${personId}/representative`, { faceId });
  return res?.data;
}

export async function deletePerson(personId) {
  const res = await apiClient.delete(`/api/people/${personId}`);
  return res?.data;
}
