const FILTER_OPTIONS = ['All', 'Filename', 'Month', 'Year'];

export function SearchFilterChips({ activeFilter, onChange }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Search filters">
      {FILTER_OPTIONS.map((filter) => {
        const active = activeFilter === filter;
        return (
          <button
            key={filter}
            type="button"
            onClick={() => onChange(filter)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition duration-120 cursor-pointer ${
              active
                ? 'bg-[#EEF0FF] dark:bg-[#253B73] border-[#4268C5] dark:border-[#B3C5FF] text-[#4268C5] dark:text-[#B3C5FF]'
                : 'bg-[#FAFAFC] dark:bg-[#1A1B21] border-[#E8EAED] dark:border-[#2F313A] text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#E2E2EA]'
            }`}
          >
            {filter}
          </button>
        );
      })}
    </div>
  );
}
