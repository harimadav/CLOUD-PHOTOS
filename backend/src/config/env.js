import 'dotenv/config';

function requireEnv(name) {
  const value = process.env[name];
  if (!value || !String(value).trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return String(value).trim();
}

function validateUrl(name, value) {
  try {
    new URL(value);
    return value;
  } catch {
    throw new Error(`Invalid URL in environment variable: ${name}`);
  }
}

const portRaw = process.env.PORT || '5000';
const port = Number(portRaw);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Invalid numeric PORT environment variable');
}

const nodeEnv = process.env.NODE_ENV || 'development';
const frontendUrl = validateUrl('FRONTEND_URL', process.env.FRONTEND_URL || 'http://localhost:5173');
const supabaseUrl = validateUrl('SUPABASE_URL', requireEnv('SUPABASE_URL'));
const supabaseServiceRoleKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY');

export const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port,
  frontendUrl,
  supabaseUrl,
  supabaseServiceRoleKey,
});
