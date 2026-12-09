import { supabaseAdmin } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';

export async function getPeopleConsentStatus(userId, db = supabaseAdmin) {
  if (!userId) {
    throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  }

  const { data, error } = await db
    .from('profiles')
    .select('people_enabled, people_consent_at')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new AppError('Failed to retrieve People consent status.', 500, 'DB_ERROR');
  }
  if (!data) {
    throw new AppError('User profile not found.', 404, 'PROFILE_NOT_FOUND');
  }

  return {
    peopleEnabled: Boolean(data.people_enabled),
    peopleConsentAt: data.people_consent_at || null,
  };
}

export async function enablePeopleConsent(userId, db = supabaseAdmin) {
  if (!userId) {
    throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  }

  const { data, error } = await db.rpc('enable_people_consent', {
    p_user_id: userId,
  });

  if (error) {
    throw new AppError(error.message || 'Failed to enable People consent.', 500, 'DB_ERROR');
  }

  const row = Array.isArray(data) ? data[0] : data;
  return {
    peopleEnabled: Boolean(row?.people_enabled),
    peopleConsentAt: row?.people_consent_at || null,
  };
}

export async function withdrawPeopleConsent(userId, db = supabaseAdmin) {
  if (!userId) {
    throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  }

  const { error } = await db.rpc('withdraw_people_consent', {
    p_user_id: userId,
  });

  if (error) {
    throw new AppError(error.message || 'Failed to withdraw People consent.', 500, 'DB_ERROR');
  }

  return {
    peopleEnabled: false,
    peopleConsentAt: null,
  };
}
