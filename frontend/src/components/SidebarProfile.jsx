import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { MaterialSymbolsIcon } from './MaterialSymbolsIcon';

export function SidebarProfile({ onNavigate }) {
  const { user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  const displayName =
    profile?.display_name ||
    user?.user_metadata?.display_name ||
    user?.email?.split('@')[0] ||
    'Account';
  const email = profile?.email || user?.email || '';
  const initials = (displayName || email || 'U').slice(0, 2).toUpperCase();

  useEffect(() => {
    if (!open) return undefined;

    function handleClickOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    }

    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  function handleSettings() {
    setOpen(false);
    onNavigate?.();
    navigate('/settings#account');
  }

  async function handleSignOut() {
    setOpen(false);
    onNavigate?.();
    await signOut();
  }

  return (
    <div
      ref={containerRef}
      className="relative shrink-0 border-t border-[#E8EAED] dark:border-[#2F313A] p-3"
    >
      {open && (
        <div
          role="menu"
          aria-label="Account menu"
          className="absolute bottom-full left-3 right-3 mb-2 rounded-2xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#1E1F26] shadow-lg p-3 space-y-3 z-50"
        >
          <div className="px-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#747684] dark:text-[#9AA0A6]">
              Account Information
            </p>
            <div className="mt-2 flex items-center gap-2.5 min-w-0">
              {profile?.avatar_url ? (
                <img
                  src={profile.avatar_url}
                  alt={displayName}
                  className="h-9 w-9 rounded-full object-cover shrink-0 border border-[#E8EAED] dark:border-[#2F313A]"
                />
              ) : (
                <div className="h-9 w-9 rounded-full bg-[#EEF0FF] dark:bg-[#253B73] text-[#4268C5] dark:text-[#B3C5FF] text-xs font-bold flex items-center justify-center shrink-0">
                  {initials}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#202124] dark:text-[#E2E2EA] truncate">
                  {displayName}
                </p>
                <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] truncate">{email}</p>
              </div>
            </div>
          </div>

          <div className="border-t border-[#E8EAED] dark:border-[#2F313A] pt-2 space-y-1">
            <button
              type="button"
              role="menuitem"
              onClick={handleSettings}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm font-medium text-[#202124] dark:text-[#E2E2EA] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] transition duration-120 cursor-pointer"
            >
              <MaterialSymbolsIcon name="manage_accounts" size={18} />
              <span>Account Settings</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={handleSignOut}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm font-medium text-[#C53935] dark:text-[#FFB4AB] hover:bg-[#FDECEC] dark:hover:bg-[#5C1414]/60 transition duration-120 cursor-pointer"
            >
              <MaterialSymbolsIcon name="logout" size={18} />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Open account menu"
        className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] focus:outline-none focus:ring-2 focus:ring-[#5277D8] transition duration-120 cursor-pointer text-left"
      >
        {profile?.avatar_url ? (
          <img
            src={profile.avatar_url}
            alt={displayName}
            className="h-8 w-8 rounded-full object-cover shrink-0 border border-[#E8EAED] dark:border-[#2F313A]"
          />
        ) : (
          <div className="h-8 w-8 rounded-full bg-[#EEF0FF] dark:bg-[#253B73] text-[#4268C5] dark:text-[#B3C5FF] text-xs font-bold flex items-center justify-center shrink-0">
            {initials}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-[#202124] dark:text-[#E2E2EA] truncate leading-tight">
            {displayName}
          </p>
          <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] truncate">{email}</p>
        </div>
        <MaterialSymbolsIcon
          name={open ? 'expand_more' : 'unfold_more'}
          size={18}
          className="text-[#5F6368] dark:text-[#9AA0A6] shrink-0"
        />
      </button>
    </div>
  );
}
