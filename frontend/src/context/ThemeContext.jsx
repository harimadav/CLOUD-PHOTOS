import { createContext, useContext, useEffect, useState } from 'react';

const STORAGE_KEY = 'cloud-photos-theme';
const VALID_THEMES = new Set(['light', 'dark', 'system']);

const ThemeContext = createContext(null);

function getStoredTheme() {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return VALID_THEMES.has(val) ? val : 'system';
  } catch {
    return 'system';
  }
}

function getSystemPrefersDark() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(getStoredTheme);
  const [systemDark, setSystemDark] = useState(getSystemPrefersDark);

  const resolvedTheme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolvedTheme === 'dark');
  }, [resolvedTheme]);

  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  function setTheme(nextTheme) {
    const safeTheme = VALID_THEMES.has(nextTheme) ? nextTheme : 'system';
    setThemeState(safeTheme);
    try {
      localStorage.setItem(STORAGE_KEY, safeTheme);
    } catch {
      // Ignore storage errors in restricted environments
    }
  }

  function toggleTheme() {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  }

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
