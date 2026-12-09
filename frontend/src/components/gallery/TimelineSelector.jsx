const TIMELINE_OPTIONS = ['Day', 'Week', 'Month', 'Year'];

export function TimelineSelector({ value, onChange }) {
  return (
    <div
      role="tablist"
      aria-label="Gallery timeline grouping"
      className="inline-flex rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#1A1B21] p-1 text-xs font-medium"
    >
      {TIMELINE_OPTIONS.map((option) => {
        const active = value === option;
        return (
          <button
            key={option}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option)}
            className={`px-3 py-1.5 rounded-lg transition duration-120 cursor-pointer ${
              active
                ? 'bg-white dark:bg-[#1E1F26] text-[#4268C5] dark:text-[#B3C5FF] font-semibold shadow-xs'
                : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#E2E2EA]'
            }`}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}
