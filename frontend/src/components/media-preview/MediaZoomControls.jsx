import { MaterialSymbolsIcon } from '../MaterialSymbolsIcon';

export function MediaZoomControls({ zoom, onZoomIn, onZoomOut, onReset }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-full bg-black/60 backdrop-blur px-2.5 py-1 text-white text-xs">
      <button
        type="button"
        onClick={onZoomOut}
        aria-label="Zoom out"
        className="p-1 rounded-full hover:bg-white/15 cursor-pointer"
      >
        <MaterialSymbolsIcon name="remove" size={16} />
      </button>
      <button
        type="button"
        onClick={onReset}
        aria-label="Reset zoom"
        className="px-2 py-0.5 font-mono cp-tabular hover:bg-white/15 rounded-full cursor-pointer"
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        type="button"
        onClick={onZoomIn}
        aria-label="Zoom in"
        className="p-1 rounded-full hover:bg-white/15 cursor-pointer"
      >
        <MaterialSymbolsIcon name="add" size={16} />
      </button>
    </div>
  );
}
