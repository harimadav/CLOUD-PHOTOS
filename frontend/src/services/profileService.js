import { supabase } from './supabaseClient';

export async function getOwnProfile(userId) {
  if (!userId) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, display_name, avatar_url, created_at, updated_at')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || 'Failed to load profile.');
  }

  return data;
}

export async function updateOwnDisplayName(userId, displayName) {
  if (!userId) {
    throw new Error('Authentication required.');
  }

  const trimmed = String(displayName || '').trim();
  if (!trimmed) {
    throw new Error('Display name cannot be empty.');
  }
  if (trimmed.length > 80) {
    throw new Error('Display name must be 80 characters or fewer.');
  }

  const { data, error } = await supabase
    .from('profiles')
    .update({ display_name: trimmed })
    .eq('id', userId)
    .select('id, email, display_name, avatar_url, created_at, updated_at')
    .single();

  if (error) {
    throw new Error(error.message || 'Failed to update display name.');
  }

  return data;
}
