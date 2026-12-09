import { NavLink } from 'react-router-dom';
import { MaterialSymbolsIcon } from './MaterialSymbolsIcon';

const MOBILE_NAV = [
  { to: '/photos', label: 'Photos', icon: 'photo_library' },
  { to: '/albums', label: 'Albums', icon: 'collections_bookmark' },
  { to: '/favorites', label: 'Favorites', icon: 'favorite' },
  { to: '/trash', label: 'Trash', icon: 'delete' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
];

export function MobileBottomNav() {
  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-[#FAFAFC]/95 dark:bg-[#1A1B21]/95 backdrop-blur border-t border-[#E8EAED] dark:border-[#2F313A] flex items-center justify-around px-1"
    >
      {MOBILE_NAV.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) =>
            `flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-xl text-[11px] font-medium transition duration-120 ${
              isActive
                ? 'text-[#4268C5] dark:text-[#B3C5FF]'
                : 'text-[#5F6368] dark:text-[#9AA0A6]'
            }`
          }
        >
          {({ isActive }) => (
            <>
              <MaterialSymbolsIcon name={item.icon} filled={isActive} size={22} />
              <span>{item.label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
