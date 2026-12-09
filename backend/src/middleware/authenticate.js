import { supabaseAdmin } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';

export async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next(new AppError('Missing or malformed Authorization header', 401, 'UNAUTHORIZED'));
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return next(new AppError('Empty Bearer token', 401, 'UNAUTHORIZED'));
    }

    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data?.user) {
      return next(new AppError('Invalid or expired access token', 401, 'UNAUTHORIZED'));
    }

    req.user = {
      id: data.user.id,
      email: data.user.email,
    };

    return next();
  } catch {
    return next(new AppError('Authentication service unavailable', 503, 'AUTH_SERVICE_ERROR'));
  }
}
