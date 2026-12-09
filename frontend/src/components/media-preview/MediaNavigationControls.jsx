import { MaterialSymbolsIcon } from '../MaterialSymbolsIcon';

export function MediaNavigationControls({ onPrev, onNext, hasPrev = false, hasNext = false }) {
  return (
    <>
      <button
        type="button"
        onClick={onPrev}
        disabled={!hasPrev}
        aria-label="Previous media"
        className="absolute left-3 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-black/50 text-white flex items-center justify-center hover:bg-black/70 disabled:opacity-30 disabled:cursor-not-allowed transition duration-120 cursor-pointer"
      >
        <MaterialSymbolsIcon name="chevron_left" size={24} />
      </button>
      <button
        type="button"
        onClick={onNext}
        disabled={!hasNext}
        aria-label="Next media"
        className="absolute right-3 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-black/50 text-white flex items-center justify-center hover:bg-black/70 disabled:opacity-30 disabled:cursor-not-allowed transition duration-120 cursor-pointer"
      >
        <MaterialSymbolsIcon name="chevron_right" size={24} />
      </button>
    </>
  );
}
