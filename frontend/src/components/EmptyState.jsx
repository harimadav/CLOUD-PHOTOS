import { MaterialSymbolsIcon } from './MaterialSymbolsIcon';

export function EmptyState({ title, description, actionLabel, onAction, icon = 'photo_library' }) {
  return (
    <div className="rounded-2xl border border-dashed border-[#E8EAED] dark:border-[#2C2E38] bg-[#FAFAFC] dark:bg-[#1A1B21] p-10 sm:p-14 text-center max-w-lg mx-auto my-8">
      <div className="mx-auto h-12 w-12 rounded-full bg-[#EEF0FF] dark:bg-[#253B73] text-[#4268C5] dark:text-[#B3C5FF] flex items-center justify-center mb-4">
        <MaterialSymbolsIcon name={icon} size={24} />
      </div>
      <h2 className="text-base font-semibold text-[#202124] dark:text-[#E2E2EA]">{title}</h2>
      <p className="text-sm text-[#5F6368] dark:text-[#A1A3B2] mt-1.5 leading-relaxed">{description}</p>
      {actionLabel && (
        <button
          type="button"
          onClick={onAction}
          disabled={!onAction}
          className={`mt-5 rounded-xl bg-[#4268C5] text-white text-sm font-semibold px-4 py-2 ${
            onAction ? 'hover:bg-[#3557AD] cursor-pointer' : 'opacity-60 cursor-not-allowed'
          }`}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
