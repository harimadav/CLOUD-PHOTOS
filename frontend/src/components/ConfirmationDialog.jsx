import { useEffect } from 'react';
import { MaterialSymbolsIcon } from './MaterialSymbolsIcon';

export function ConfirmationDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  loading = false,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(e) {
      if (e.key === 'Escape' && !loading) {
        onCancel?.();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  const confirmClasses =
    variant === 'danger'
      ? 'bg-[#D93025] hover:bg-[#B3261E] text-white'
      : 'bg-[#4268C5] hover:bg-[#3557AD] text-white';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#1E1F26] shadow-xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div
            className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${
              variant === 'danger'
                ? 'bg-[#FDECEC] dark:bg-[#5C1414]/60 text-[#D93025] dark:text-[#F28B82]'
                : 'bg-[#EEF0FF] dark:bg-[#253B73] text-[#4268C5] dark:text-[#B3C5FF]'
            }`}
          >
            <MaterialSymbolsIcon name={variant === 'danger' ? 'warning' : 'help'} size={20} />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[#202124] dark:text-[#E2E2EA]">{title}</h3>
            <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
              {message}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] px-4 py-2 text-sm font-medium text-[#202124] dark:text-[#E2E2EA] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] disabled:opacity-50 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-50 cursor-pointer ${confirmClasses}`}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
