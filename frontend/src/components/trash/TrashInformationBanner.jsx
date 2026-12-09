import { MaterialSymbolsIcon } from '../MaterialSymbolsIcon';

export function TrashInformationBanner() {
  return (
    <div className="rounded-2xl border border-[#E5A13A]/40 bg-[#E5A13A]/10 dark:bg-[#E5A13A]/15 px-4 py-3.5 flex items-start gap-3">
      <MaterialSymbolsIcon
        name="schedule"
        size={20}
        className="text-[#E5A13A] shrink-0 mt-0.5"
      />
      <div className="text-sm">
        <p className="font-semibold text-[#202124] dark:text-[#E2E2EA]">
          48-hour automatic permanent deletion
        </p>
        <p className="text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
          Items moved to Trash can be restored within 48 hours. After 48 hours, they are permanently deleted.
        </p>
      </div>
    </div>
  );
}
