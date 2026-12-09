import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from '../components/BrandLogo';
import { MaterialSymbolsIcon } from '../components/MaterialSymbolsIcon';

export function RegisterPage() {
  const navigate = useNavigate();
  const { signUp } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const trimmedName = displayName.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName) {
      setError('Display name is required.');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const { data, error: signUpError } = await signUp({
        email: trimmedEmail,
        password,
        displayName: trimmedName,
      });

      if (signUpError) {
        setError(signUpError.message || 'Unable to create account.');
        return;
      }

      if (data?.user && !data?.session) {
        navigate('/auth/confirm', { state: { email: trimmedEmail } });
        return;
      }

      navigate('/auth/confirm', { state: { email: trimmedEmail } });
    } catch {
      setError('Network error. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#121319] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white dark:bg-[#1E1F26] rounded-2xl shadow-sm border border-[#E8EAED] dark:border-[#2C2E38] p-8 sm:p-10">
        <div className="mb-6 space-y-2">
          <BrandLogo size="md" />
          <h1 className="text-xl font-bold text-[#202124] dark:text-[#E2E2EA] pt-2">Create your account</h1>
          <p className="text-sm text-[#5F6368] dark:text-[#A1A3B2]">
            Start organizing your private photos and videos.
          </p>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-xl bg-[#FDECEC] dark:bg-[#3A1B1E] border border-[#F5C2C0] dark:border-[#7A2E33] px-4 py-3 text-sm text-[#8C1D1A] dark:text-[#F5B8B5]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="reg-name" className="block text-sm font-medium text-[#202124] mb-1.5">
              Display name
            </label>
            <input
              id="reg-name"
              type="text"
              autoComplete="name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Your name"
              className="w-full rounded-xl border border-[#E8EAED] bg-white px-3.5 py-2.5 text-sm text-[#202124] placeholder:text-[#747684] focus:outline-none focus:ring-2 focus:ring-[#5277D8] focus:border-transparent transition duration-120"
            />
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-sm font-medium text-[#202124] mb-1.5">
              Email address
            </label>
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-[#E8EAED] bg-white px-3.5 py-2.5 text-sm text-[#202124] placeholder:text-[#747684] focus:outline-none focus:ring-2 focus:ring-[#5277D8] focus:border-transparent transition duration-120"
            />
          </div>

          <div>
            <label htmlFor="reg-password" className="block text-sm font-medium text-[#202124] mb-1.5">
              Password
            </label>
            <div className="relative">
              <input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-xl border border-[#E8EAED] bg-white px-3.5 py-2.5 pr-16 text-sm text-[#202124] placeholder:text-[#747684] focus:outline-none focus:ring-2 focus:ring-[#5277D8] focus:border-transparent transition duration-120"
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

          <div>
            <label htmlFor="reg-confirm" className="block text-sm font-medium text-[#202124] mb-1.5">
              Confirm password
            </label>
            <input
              id="reg-confirm"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your password"
              className="w-full rounded-xl border border-[#E8EAED] bg-white px-3.5 py-2.5 text-sm text-[#202124] placeholder:text-[#747684] focus:outline-none focus:ring-2 focus:ring-[#5277D8] focus:border-transparent transition duration-120"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#4268C5] hover:bg-[#3557AB] disabled:opacity-60 text-white font-semibold py-2.5 px-4 text-sm transition duration-120 cursor-pointer"
          >
            {loading ? 'Creating account...' : 'Create Account'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-[#5F6368]">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-[#4268C5] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
