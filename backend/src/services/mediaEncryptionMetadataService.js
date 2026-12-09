import { supabaseAdmin } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { CPENC1_VERSION } from '../crypto/cpenc1.js';

const SUPPORTED_ENC_VERSIONS = new Set([CPENC1_VERSION]);

function validateEncryptionMetadataInput({ wrappedDek, kekVersion, encFormatVersion }) {
  if (!wrappedDek || typeof wrappedDek !== 'string' || !wrappedDek.startsWith('w1:')) {
    throw new AppError('Invalid or missing wrapped DEK.', 400, 'INVALID_WRAPPED_DEK');
  }
  if (!kekVersion || typeof kekVersion !== 'string' || !/^v[1-9]\d*$/.test(kekVersion.trim())) {
    throw new AppError('Invalid or missing KEK version.', 400, 'KEK_VERSION_INVALID');
  }
  const ver = Number(encFormatVersion);
  if (!Number.isInteger(ver) || !SUPPORTED_ENC_VERSIONS.has(ver)) {
    throw new AppError('Unsupported encryption format version.', 400, 'UNSUPPORTED_ENC_VERSION');
  }
  return {
    wrappedDek: wrappedDek.trim(),
    kekVersion: kekVersion.trim(),
    encFormatVersion: ver,
  };
}

export async function persistMediaEncryptionMetadata(
  { userId, mediaId, wrappedDek, kekVersion, encFormatVersion = CPENC1_VERSION },
  db = supabaseAdmin
) {
  if (!userId || !mediaId) {
    throw new AppError('userId and mediaId are required.', 400, 'INVALID_MEDIA_CONTEXT');
  }
  const validated = validateEncryptionMetadataInput({ wrappedDek, kekVersion, encFormatVersion });

  const { data, error } = await db
    .from('media')
    .update({
      is_encrypted: true,
      wrapped_dek: validated.wrappedDek,
      kek_version: validated.kekVersion,
      enc_format_version: validated.encFormatVersion,
    })
    .eq('id', mediaId)
    .eq('user_id', userId)
    .select('id, user_id, is_encrypted, kek_version, enc_format_version')
    .maybeSingle();

  if (error) {
    throw new AppError('Failed to persist encryption metadata.', 500, 'ENCRYPTION_METADATA_PERSIST_FAILED');
  }
  if (!data) {
    throw new AppError('Media record not found.', 404, 'MEDIA_NOT_FOUND');
  }
  return data;
}

export async function getMediaEncryptionMetadata({ userId, mediaId }, db = supabaseAdmin) {
  if (!userId || !mediaId) {
    throw new AppError('userId and mediaId are required.', 400, 'INVALID_MEDIA_CONTEXT');
  }

  const { data, error } = await db
    .from('media')
    .select('id, user_id, is_encrypted, wrapped_dek, kek_version, enc_format_version')
    .eq('id', mediaId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    throw new AppError('Failed to retrieve encryption metadata.', 500, 'ENCRYPTION_METADATA_FETCH_FAILED');
  }
  if (!data) {
    throw new AppError('Media record not found.', 404, 'MEDIA_NOT_FOUND');
  }

  if (!data.is_encrypted) {
    return {
      id: data.id,
      userId: data.user_id,
      isEncrypted: false,
      wrappedDek: null,
      kekVersion: null,
      encFormatVersion: null,
    };
  }

  // Fail closed if encrypted record is missing required metadata
  if (!data.wrapped_dek || !data.kek_version || !SUPPORTED_ENC_VERSIONS.has(Number(data.enc_format_version))) {
    throw new AppError(
      'Encrypted media record has missing or unsupported encryption metadata.',
      500,
      'INVALID_ENCRYPTION_METADATA'
    );
  }

  return {
    id: data.id,
    userId: data.user_id,
    isEncrypted: true,
    wrappedDek: data.wrapped_dek,
    kekVersion: data.kek_version,
    encFormatVersion: Number(data.enc_format_version),
  };
}

export async function updateRewrappedDek(
  { userId, mediaId, wrappedDek, kekVersion, encFormatVersion = CPENC1_VERSION },
  db = supabaseAdmin
) {
  if (!userId || !mediaId) {
    throw new AppError('userId and mediaId are required.', 400, 'INVALID_MEDIA_CONTEXT');
  }
  const validated = validateEncryptionMetadataInput({ wrappedDek, kekVersion, encFormatVersion });

  const { data, error } = await db
    .from('media')
    .update({
      wrapped_dek: validated.wrappedDek,
      kek_version: validated.kekVersion,
      enc_format_version: validated.encFormatVersion,
    })
    .eq('id', mediaId)
    .eq('user_id', userId)
    .eq('is_encrypted', true)
    .select('id, user_id, is_encrypted, kek_version, enc_format_version')
    .maybeSingle();

  if (error) {
    throw new AppError('Failed to update rewrapped DEK.', 500, 'ENCRYPTION_METADATA_UPDATE_FAILED');
  }
  if (!data) {
    throw new AppError('Encrypted media record not found.', 404, 'MEDIA_NOT_FOUND');
  }
  return data;
}
