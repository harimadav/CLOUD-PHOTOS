export function BulkSelectionToolbar({
  selectedCount,
  totalCount,
  onSelectAll,
  onClear,
  children,
}) {
  if (!selectedCount || selectedCount <= 0) return null;

  const allSelected = totalCount > 0 && selectedCount >= totalCount;

  return (
    <div
      role="region"
      aria-label="Bulk selection actions"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#4268C5]/30 bg-[#EEF0FF]/70 dark:bg-[#253B73]/40 px-4 py-2.5"
    >
      <div className="flex items-center gap-3">
        <span className="text-sm font-semibold text-[#202124] dark:text-[#E2E2EA]">
          {selectedCount} selected
        </span>
        <button
          type="button"
          onClick={allSelected ? onClear : onSelectAll}
          className="text-xs font-medium text-[#4268C5] dark:text-[#B3C5FF] hover:underline cursor-pointer"
        >
          {allSelected ? 'Deselect all' : `Select all (${totalCount})`}
        </button>
        <button
          type="button"
          onClick={onClear}
          className="text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:underline cursor-pointer"
        >
          Clear
        </button>
      </div>

      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
