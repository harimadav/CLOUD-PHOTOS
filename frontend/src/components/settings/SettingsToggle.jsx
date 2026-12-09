export function SettingsToggle({ label, description, checked, onChange }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5">
      <div className="min-w-0">
        <p className="text-sm font-medium text-[#202124] dark:text-[#E2E2EA]">{label}</p>
        {description && (
          <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">{description}</p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-120 cursor-pointer ${
          checked ? 'bg-[#4268C5] dark:bg-[#5277D8]' : 'bg-[#E8EAED] dark:bg-[#2F313A]'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-xs transform transition duration-120 ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}
