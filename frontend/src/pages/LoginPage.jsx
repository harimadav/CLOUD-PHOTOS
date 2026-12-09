import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from '../components/BrandLogo';
import { MaterialSymbolsIcon } from '../components/MaterialSymbolsIcon';

export function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from?.pathname || '/photos';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    try {
      const { data, error: authError } = await signIn(trimmedEmail, password);

      if (authError) {
        if (authError.message?.toLowerCase().includes('email not confirmed')) {
          setError('Your email is not confirmed yet. Please check your inbox.');
        } else if (authError.message?.toLowerCase().includes('invalid login credentials')) {
          setError('Incorrect email or password.');
        } else {
          setError(authError.message || 'Unable to sign in. Please try again.');
        }
        return;
      }

      if (data?.session) {
        navigate(from, { replace: true });
      }
    } catch {
      setError('Network error. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#121319] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl bg-white dark:bg-[#1E1F26] rounded-2xl shadow-sm border border-[#E8EAED] dark:border-[#2C2E38] overflow-hidden grid grid-cols-1 md:grid-cols-2">
        <div className="bg-[#FAFAFC] dark:bg-[#1A1B21] border-b md:border-b-0 md:border-r border-[#E8EAED] dark:border-[#2C2E38] p-8 sm:p-10 flex flex-col justify-between gap-6">
          <BrandLogo size="lg" />
          <div className="space-y-3">
            <h2 className="text-2xl font-bold tracking-tight text-[#202124] dark:text-[#E2E2EA]">
              Your private photo &amp; video cloud.
            </h2>
            <p className="text-sm text-[#5F6368] dark:text-[#A1A3B2] leading-relaxed">
              Original-quality storage, date-grouped galleries, albums, and private access —
              all in one clean workspace.
            </p>
          </div>
          <p className="text-xs text-[#747684] dark:text-[#A1A3B2]">
            Protected by Supabase Authentication &amp; Row Level Security.
          </p>
        </div>

        <div className="p-8 sm:p-10 flex flex-col justify-center">
          <div className="mb-6">
            <h1 className="text-xl font-bold text-[#202124] dark:text-[#E2E2EA]">Welcome back</h1>
            <p className="text-sm text-[#5F6368] dark:text-[#A1A3B2] mt-1">Sign in to access your CLOUD PHOTOS library.</p>
          </div>

          {error && (
            <div role="alert" className="mb-4 rounded-xl bg-[#FDECEC] dark:bg-[#3A1B1E] border border-[#F5C2C0] dark:border-[#7A2E33] px-4 py-3 text-sm text-[#8C1D1A] dark:text-[#F5B8B5]">
              {error}
            </div>
          )}

          {successMsg && (
            <div role="status" className="mb-4 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800">
              {successMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="login-email" className="block text-sm font-medium text-[#202124] dark:text-[#E2E2EA] mb-1.5">
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2C2E38] bg-white dark:bg-[#121319] px-3.5 py-2.5 text-sm text-[#202124] dark:text-[#E2E2EA] placeholder:text-[#747684] focus:outline-none focus:ring-2 focus:ring-[#5277D8] focus:border-transparent transition duration-120"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-medium text-[#202124] dark:text-[#E2E2EA] mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2C2E38] bg-white dark:bg-[#121319] px-3.5 py-2.5 pr-16 text-sm text-[#202124] dark:text-[#E2E2EA] placeholder:text-[#747684] focus:outline-none focus:ring-2 focus:ring-[#5277D8] focus:border-transparent transition duration-120"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#4268C5] dark:hover:text-[#B3C5FF] focus:outline-none inline-flex items-center"
                >
                  <MaterialSymbolsIcon name={showPassword ? 'visibility_off' : 'visibility'} size={18} />
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-[#4268C5] hover:bg-[#3557AB] disabled:opacity-60 text-white font-semibold py-2.5 px-4 text-sm transition duration-120 cursor-pointer"
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-[#5F6368] dark:text-[#A1A3B2]">
            Don&apos;t have an account?{' '}
            <Link to="/register" className="font-semibold text-[#4268C5] dark:text-[#B3C5FF] hover:underline">
              Create account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
