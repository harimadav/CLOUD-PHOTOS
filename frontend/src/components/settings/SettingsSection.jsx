import { MaterialSymbolsIcon } from '../MaterialSymbolsIcon';

export function SettingsSection({ icon, title, subtitle, children }) {
  return (
    <section className="rounded-2xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#1E1F26] p-5 sm:p-6 space-y-4">
      <div className="flex items-start gap-3">
        {icon && (
          <div className="h-9 w-9 rounded-xl bg-[#EEF0FF] dark:bg-[#253B73] text-[#4268C5] dark:text-[#B3C5FF] flex items-center justify-center shrink-0">
            <MaterialSymbolsIcon name={icon} size={20} />
          </div>
        )}
        <div>
          <h2 className="text-base font-semibold text-[#202124] dark:text-[#E2E2EA]">{title}</h2>
          {subtitle && (
            <p className="text-xs sm:text-sm text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}
