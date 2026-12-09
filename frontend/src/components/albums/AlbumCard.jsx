import { MaterialSymbolsIcon } from '../MaterialSymbolsIcon';

export function AlbumCard({ album, onOpen }) {
  return (
    <button
      type="button"
      onClick={() => onOpen?.(album)}
      className="group text-left rounded-2xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#1E1F26] overflow-hidden hover:border-[#4268C5] dark:hover:border-[#B3C5FF] transition duration-120 cursor-pointer"
    >
      <div className="aspect-[4/3] bg-[#F1F3F6] dark:bg-[#1A1B21] flex items-center justify-center overflow-hidden">
        {album?.coverUrl ? (
          <img
            src={album.coverUrl}
            alt={album.name}
            className="w-full h-full object-cover group-hover:scale-[1.02] transition duration-120"
          />
        ) : (
          <MaterialSymbolsIcon
            name="collections_bookmark"
            size={36}
            className="text-[#747684] dark:text-[#9AA0A6]"
          />
        )}
      </div>
      <div className="p-3.5">
        <h3 className="text-sm font-semibold text-[#202124] dark:text-[#E2E2EA] truncate">
          {album.name}
        </h3>
        <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5 cp-tabular">
          {album.itemCount ?? 0} items
        </p>
      </div>
    </button>
  );
}
