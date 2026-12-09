import { useRef, useState } from 'react';
import { MaterialSymbolsIcon } from '../MaterialSymbolsIcon';
import { useSettings } from '../../hooks/useSettings';
import { uploadSingleFile, validateUploadFile } from '../../services/uploadService';

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB'];
  const i = Math.min(2, Math.floor(Math.log(bytes) / Math.log(k)));
  return `${(bytes / k ** i).toFixed(i === 0 ? 0 : 1)} ${sizes[i]}`;
}

export function UploadModal({ open, onClose, onUploadComplete }) {
  const { settings } = useSettings();
  const inputRef = useRef(null);
  const xhrMapRef = useRef(new Map());
  const startingRef = useRef(false);
  const [items, setItems] = useState([]);
  const [isDragging, setIsDragging] = useState(false);

  if (!open) return null;

  function addFiles(fileList) {
    const next = Array.from(fileList || []).map((file) => {
      const validationError = validateUploadFile(file);
      return {
        localId: crypto.randomUUID(),
        idempotencyKey: crypto.randomUUID(),
        file,
        status: validationError ? 'failed' : 'selected',
        error: validationError,
        progress: 0,
      };
    });
    setItems((prev) => [...prev, ...next]);
  }

  function removeItem(localId) {
    setItems((prev) => prev.filter((item) => item.localId !== localId));
  }

  async function runUploadForItem(item, useNewKey = false) {
    const key = useNewKey ? crypto.randomUUID() : item.idempotencyKey;
    setItems((prev) =>
      prev.map((x) =>
        x.localId === item.localId
          ? { ...x, idempotencyKey: key, status: 'uploading', error: null, progress: 0 }
          : x
      )
    );

    try {
      const result = await uploadSingleFile({
        file: item.file,
        idempotencyKey: key,
        onXhrReady: (xhr) => xhrMapRef.current.set(item.localId, xhr),
        onProgress: ({ percent }) => {
          setItems((prev) =>
            prev.map((x) => (x.localId === item.localId ? { ...x, progress: percent } : x))
          );
        },
        onStageChange: (stage) => {
          setItems((prev) =>
            prev.map((x) => (x.localId === item.localId ? { ...x, status: stage } : x))
          );
        },
      });

      setItems((prev) =>
        prev.map((x) =>
          x.localId === item.localId ? { ...x, status: 'completed', progress: 100 } : x
        )
      );
      onUploadComplete?.(result?.media);
    } catch (err) {
      const nextStatus = err.code === 'ABORTED' ? 'cancelled' : 'failed';
      setItems((prev) =>
        prev.map((x) =>
          x.localId === item.localId
            ? { ...x, status: nextStatus, error: err.message, errorCode: err.code }
            : x
        )
      );
    } finally {
      xhrMapRef.current.delete(item.localId);
    }
  }

  async function handleStartAll() {
    if (startingRef.current) return;
    const pending = items.filter((i) => i.status === 'selected');
    if (pending.length === 0) return;

    startingRef.current = true;
    try {
      const pendingIds = new Set(pending.map((i) => i.localId));
      setItems((prev) =>
        prev.map((x) => (pendingIds.has(x.localId) ? { ...x, status: 'queued' } : x))
      );

      const queue = [...pending];
      let rateLimited = false;
      const concurrency = Math.min(2, queue.length);

      async function worker() {
        while (queue.length > 0 && !rateLimited) {
          const nextItem = queue.shift();
          if (!nextItem) break;
          await runUploadForItem(nextItem, false);
          setItems((prev) => {
            const updated = prev.find((x) => x.localId === nextItem.localId);
            if (updated?.errorCode === 'TELEGRAM_FLOOD_WAIT') {
              rateLimited = true;
            }
            return prev;
          });
        }
      }

      await Promise.all(Array.from({ length: concurrency }, () => worker()));
    } finally {
      startingRef.current = false;
    }
  }

  function handleCancelItem(localId) {
    const xhr = xhrMapRef.current.get(localId);
    if (xhr) xhr.abort();
  }

  const hasSelected = items.some((i) => i.status === 'selected');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Upload Photos and Videos"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-xl rounded-2xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#1E1F26] shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-5 py-4 border-b border-[#E8EAED] dark:border-[#2F313A] flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#202124] dark:text-[#E2E2EA]">
            Upload Photos &amp; Videos
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upload dialog"
            className="p-1.5 rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] cursor-pointer"
          >
            <MaterialSymbolsIcon name="close" size={20} />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              addFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            className={`rounded-2xl border-2 border-dashed p-6 text-center cursor-pointer transition duration-120 ${
              isDragging
                ? 'border-[#4268C5] bg-[#EEF0FF]/60 dark:bg-[#253B73]/40'
                : 'border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#1A1B21] hover:border-[#4268C5]'
            }`}
          >
            <MaterialSymbolsIcon
              name="cloud_upload"
              size={32}
              className="text-[#4268C5] dark:text-[#B3C5FF] mb-2"
            />
            <p className="text-sm font-medium text-[#202124] dark:text-[#E2E2EA]">
              Drag &amp; drop photos or videos here, or click to browse
            </p>
            <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] mt-1">
              Maximum 50 MiB per file
            </p>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {items.length > 0 && (
            <ul className="space-y-2.5">
              {items.map((item) => {
                const blockedRetry =
                  item.errorCode === 'UNKNOWN_OUTCOME_RETRY_BLOCKED' ||
                  item.errorCode === 'IDEMPOTENCY_KEY_CONFLICT';

                return (
                  <li
                    key={item.localId}
                    className="relative overflow-hidden rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#1A1B21] p-3"
                  >
                    {(item.status === 'uploading' || item.status === 'storing') && (
                      <div
                        className="absolute inset-y-0 left-0 bg-[#5277D8]/15 dark:bg-[#B3C5FF]/15 transition-all duration-120 pointer-events-none"
                        style={{ width: `${item.progress}%` }}
                      />
                    )}
                    <div className="relative flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#202124] dark:text-[#E2E2EA] truncate">
                          {item.file.name}
                        </p>
                        <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] cp-tabular">
                          {formatBytes(item.file.size)} •{' '}
                          {item.status === 'uploading' && `Uploading (${item.progress}%)`}
                          {item.status === 'storing' && 'Storing in Cloud...'}
                          {item.status === 'completed' && 'Completed'}
                          {item.status === 'selected' &&
                            (settings.confirmUpload ? 'Waiting for confirmation' : 'Ready')}
                          {item.status === 'cancelled' && 'Cancelled'}
                          {item.status === 'failed' && (item.error || 'Failed')}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.status === 'selected' && (
                          <button
                            type="button"
                            onClick={() => removeItem(item.localId)}
                            aria-label={`Remove ${item.file.name}`}
                            className="p-1.5 rounded-lg text-[#5F6368] hover:text-[#C53935] cursor-pointer"
                          >
                            <MaterialSymbolsIcon name="delete" size={18} />
                          </button>
                        )}
                        {item.status === 'uploading' && (
                          <button
                            type="button"
                            onClick={() => handleCancelItem(item.localId)}
                            className="text-xs font-medium text-[#C53935] hover:underline cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                        {item.status === 'failed' && !validateUploadFile(item.file) && (
                          <button
                            type="button"
                            onClick={() => runUploadForItem(item, blockedRetry)}
                            className="text-xs font-semibold text-[#4268C5] dark:text-[#B3C5FF] hover:underline cursor-pointer"
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#E8EAED] dark:border-[#2F313A] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] px-4 py-2 text-sm font-medium text-[#202124] dark:text-[#E2E2EA] cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            disabled={!hasSelected}
            onClick={handleStartAll}
            className="rounded-xl bg-[#4268C5] hover:bg-[#3557AB] disabled:opacity-50 text-white text-sm font-semibold px-4 py-2 cursor-pointer"
          >
            Upload Selected
          </button>
        </div>
      </div>
    </div>
  );
}
