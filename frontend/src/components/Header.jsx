import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export function Header({ onOpenMenu }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchQuery, setSearchQuery] = useState('');
  const { user, profile, signOut } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const displayName =
    profile?.display_name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || 'User';

  useEffect(() => {
    if (location.pathname !== '/search') {
      setSearchQuery('');
    }
  }, [location.pathname]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    const timer = setTimeout(() => {
      if (trimmed) {
        const target = `/search?q=${encodeURIComponent(trimmed)}`;
        if (`${location.pathname}${location.search}` !== target) {
          navigate(target);
        }
      } else if (location.pathname === '/search') {
        navigate('/photos');
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [searchQuery, location.pathname, location.search, navigate]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/photos');
  }

  return (
    <header className="h-16 bg-white dark:bg-[#121319] border-b border-[#E8EAED] dark:border-[#2C2E38] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
      <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0 max-w-xl">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open navigation"
          className="lg:hidden p-2 rounded-lg text-[#5F6368] hover:bg-[#F1F3F6]"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        <form onSubmit={handleSearchSubmit} className="relative flex-1">
          <svg
            className="h-4 w-4 text-[#747684] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search photos and videos"
            placeholder="Search photos and videos"
            className="w-full rounded-xl bg-[#F7F8FA] dark:bg-[#1E1F26] border border-[#E8EAED] dark:border-[#2C2E38] pl-10 pr-4 py-2 text-sm text-[#202124] dark:text-[#E2E2EA] placeholder:text-[#747684] focus:outline-none focus:ring-2 focus:ring-[#5277D8]"
          />
        </form>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
          className="p-2 rounded-xl border border-[#E8EAED] dark:border-[#2C2E38] bg-[#FAFAFC] dark:bg-[#1A1B21] text-[#5F6368] dark:text-[#A1A3B2] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] transition duration-120 cursor-pointer"
        >
          {resolvedTheme === 'dark' ? '☀️' : '🌙'}
        </button>

        <div className="hidden sm:block text-right">
          <p className="text-sm font-medium text-[#202124] dark:text-[#E2E2EA] leading-tight">{displayName}</p>
          <p className="text-xs text-[#5F6368] dark:text-[#A1A3B2]">{user?.email}</p>
        </div>

        <button
          type="button"
          onClick={() => signOut()}
          className="rounded-xl border border-[#E8EAED] dark:border-[#2C2E38] bg-[#FAFAFC] dark:bg-[#1A1B21] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] px-3 sm:px-3.5 py-2 text-xs font-semibold text-[#202124] dark:text-[#E2E2EA] whitespace-nowrap transition duration-120 cursor-pointer"
        >
          Sign Out
        </button>
      </div>
    </header>
  );
}
