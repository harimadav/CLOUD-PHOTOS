import { MaterialSymbolsIcon } from '../MaterialSymbolsIcon';

export function MediaViewerToolbar({ onClose, showInfo, onToggleInfo }) {
  return (
    <div className="h-14 px-4 flex items-center justify-between border-b border-[#2F313A] bg-[#1A1B21]/95 text-[#E2E2EA] shrink-0">
      <button
        type="button"
        onClick={onClose}
        aria-label="Close media preview"
        className="p-2 rounded-xl hover:bg-[#282A30] transition duration-120 cursor-pointer"
      >
        <MaterialSymbolsIcon name="close" size={22} />
      </button>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled
          title="Favorite (Phase 10)"
          aria-label="Favorite (Phase 10)"
          className="p-2 rounded-xl opacity-50 cursor-not-allowed"
        >
          <MaterialSymbolsIcon name="favorite" size={20} />
        </button>
        <button
          type="button"
          disabled
          title="Download original (Phase 8)"
          aria-label="Download original (Phase 8)"
          className="p-2 rounded-xl opacity-50 cursor-not-allowed"
        >
          <MaterialSymbolsIcon name="download" size={20} />
        </button>
        <button
          type="button"
          disabled
          title="Move to Trash (Phase 11)"
          aria-label="Move to Trash (Phase 11)"
          className="p-2 rounded-xl opacity-50 cursor-not-allowed"
        >
          <MaterialSymbolsIcon name="delete" size={20} />
        </button>
        <button
          type="button"
          onClick={onToggleInfo}
          aria-label="Toggle media details"
          aria-pressed={showInfo}
          className={`p-2 rounded-xl transition duration-120 cursor-pointer ${
            showInfo ? 'bg-[#253B73] text-[#B3C5FF]' : 'hover:bg-[#282A30]'
          }`}
        >
          <MaterialSymbolsIcon name="info" size={20} />
        </button>
      </div>
    </div>
  );
}
