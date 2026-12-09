import { supabaseAdmin } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';

const ALLOWED_TABLES = new Set(['media', 'albums', 'upload_jobs']);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function assertRecordOwnership(table, recordId, userId) {
  if (!ALLOWED_TABLES.has(table)) {
    throw new AppError('Invalid resource table', 400, 'INVALID_TABLE');
  }
  if (!UUID_REGEX.test(String(recordId || '')) || !UUID_REGEX.test(String(userId || ''))) {
    throw new AppError('Invalid resource or user identifier', 400, 'INVALID_ID');
  }

  const { data, error } = await supabaseAdmin
    .from(table)
    .select('id, user_id')
    .eq('id', recordId)
    .maybeSingle();

  if (error) {
    throw new AppError('Database ownership check failed', 500, 'DB_ERROR');
  }
  if (!data) {
    throw new AppError('Resource not found', 404, 'NOT_FOUND');
  }
  if (data.user_id !== userId) {
    throw new AppError('Access denied', 403, 'FORBIDDEN');
  }

  return data;
}
