import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmationDialog } from '../components/ConfirmationDialog';
import { BulkSelectionToolbar } from '../components/BulkSelectionToolbar';
import { EmptyState } from '../components/EmptyState';
import { MediaPreviewModal } from '../components/gallery/MediaPreviewModal';
import { MediaThumbnail } from '../components/gallery/MediaThumbnail';
import { TrashInformationBanner } from '../components/trash/TrashInformationBanner';
import { useBulkSelection } from '../hooks/useBulkSelection';
import {
  bulkRestoreMedia,
  bulkDeleteMedia,
  deleteMediaPermanently,
  fetchMediaList,
  restoreMedia,
} from '../services/mediaService';

function getRetentionInfo(purgeAt) {
  if (!purgeAt) return { eligible: false, label: 'Retention pending' };
  const diffMs = new Date(purgeAt).getTime() - Date.now();
  if (diffMs <= 0) {
    return { eligible: true, label: 'Eligible for permanent deletion' };
  }
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  if (hours > 0) {
    return { eligible: false, label: `${hours}h ${minutes}m remaining` };
  }
  return { eligible: false, label: `${Math.max(1, minutes)}m remaining` };
}

export function TrashPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ hasMore: false, nextCursor: null });
  const [selectedMediaId, setSelectedMediaId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const {
    selectedIds,
    selectedSet,
    selectedCount,
    toggleSelection,
    selectAll,
    clearSelection,
    pruneSelection,
  } = useBulkSelection();
  const [bulkRestoreOpen, setBulkRestoreOpen] = useState(false);
  const [bulkRestoring, setBulkRestoring] = useState(false);

  const loadTrash = useCallback(async (signal) => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchMediaList({ limit: 50, status: 'trashed', signal });
      setItems(data.items || []);
      setPagination(data.pagination || { hasMore: false, nextCursor: null });
    } catch (err) {
      if (err?.code !== 'ABORTED') {
        setError(err?.message || 'Failed to load Trash.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadTrash(controller.signal);
    return () => controller.abort();
  }, [loadTrash]);

  async function handleLoadMore() {
    if (!pagination.hasMore || !pagination.nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await fetchMediaList({
        limit: 50,
        status: 'trashed',
        cursor: pagination.nextCursor,
      });
      setItems((prev) => {
        const existingIds = new Set(prev.map((i) => i.id));
        const fresh = (data.items || []).filter((i) => !existingIds.has(i.id));
        return [...prev, ...fresh];
      });
      setPagination(data.pagination || { hasMore: false, nextCursor: null });
    } catch (err) {
      setError(err?.message || 'Failed to load more trashed items.');
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleRestore(item) {
    if (!item?.id || busyId) return;
    setBusyId(item.id);
    setActionError('');
    try {
      await restoreMedia(item.id);
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      if (selectedMediaId === item.id) setSelectedMediaId(null);
    } catch (err) {
      setActionError(err?.message || 'Failed to restore item.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget?.id || deleting) return;
    setDeleting(true);
    setActionError('');
    try {
      await deleteMediaPermanently(deleteTarget.id);
      setItems((prev) => prev.filter((i) => i.id !== deleteTarget.id));
      if (selectedMediaId === deleteTarget.id) setSelectedMediaId(null);
      setDeleteTarget(null);
    } catch (err) {
      setActionError(err?.message || 'Failed to permanently delete item.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  async function handleConfirmBulkDelete() {
    if (bulkDeleting || selectedIds.length === 0) return;
    setBulkDeleting(true);
    setActionError('');
    try {
      const res = await bulkDeleteMedia(selectedIds);
      const succeededIds = new Set(res?.succeeded || []);
      if (succeededIds.size > 0) {
        setItems((prev) => prev.filter((item) => !succeededIds.has(item.id)));
      }
      clearSelection();
      setBulkDeleteOpen(false);
      if (res?.failed?.length > 0) {
        setActionError(`${res.failed.length} item(s) could not be permanently deleted.`);
      }
    } catch (err) {
      setActionError(err?.message || 'Failed to permanently delete selected items.');
    } finally {
      setBulkDeleting(false);
    }
  }

  async function handleConfirmBulkRestore() {
    if (bulkRestoring || selectedIds.length === 0) return;
    setBulkRestoring(true);
    setActionError('');
    try {
      const res = await bulkRestoreMedia(selectedIds);
      const succeededSet = new Set(res.succeeded || []);
      setItems((prev) => {
        const next = prev.filter((i) => !succeededSet.has(i.id));
        pruneSelection(next.map((i) => i.id));
        return next;
      });
      if (res.failed?.length > 0) {
        setActionError(`Restored ${res.succeeded.length} item(s). ${res.failed.length} failed.`);
      } else {
        clearSelection();
      }
      setBulkRestoreOpen(false);
    } catch (err) {
      setActionError(err?.message || 'Failed to restore selected items.');
      setBulkRestoreOpen(false);
    } finally {
      setBulkRestoring(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#202124] dark:text-[#E2E2EA]">
          Trash
        </h1>
        <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
          Review recently deleted items before permanent removal.
        </p>
      </div>

      <TrashInformationBanner />

      <BulkSelectionToolbar
        selectedCount={selectedCount}
        totalCount={items.length}
        onSelectAll={() => selectAll(items.map((i) => i.id))}
        onClear={clearSelection}
      >
        <button
          type="button"
          onClick={() => setBulkRestoreOpen(true)}
          disabled={bulkRestoring || bulkDeleting}
          className="rounded-xl bg-[#4268C5] hover:bg-[#3557AD] text-white text-xs font-semibold px-3.5 py-1.5 disabled:opacity-50 cursor-pointer"
        >
          Restore Selected
        </button>
        <button
          type="button"
          onClick={() => setBulkDeleteOpen(true)}
          disabled={bulkRestoring || bulkDeleting}
          className="rounded-xl bg-[#B3261E] hover:bg-[#8C1D18] text-white text-xs font-semibold px-3.5 py-1.5 disabled:opacity-50 cursor-pointer"
        >
          Delete Permanently
        </button>
      </BulkSelectionToolbar>

      {actionError && (
        <div className="rounded-xl border border-[#F5C2C0] dark:border-[#7A2E33] bg-[#FDECEC] dark:bg-[#5C1414]/40 px-4 py-3 text-xs text-[#8C1D1A] dark:text-[#FFDAD6]">
          {actionError}
        </div>
      )}

      {loading ? (
        <div className="py-16 text-center text-sm text-[#5F6368] dark:text-[#9AA0A6]">
          Loading Trash...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[#F5C2C0] dark:border-[#7A2E33] bg-[#FDECEC] dark:bg-[#5C1414]/40 p-6 text-center space-y-3">
          <p className="text-sm text-[#8C1D1A] dark:text-[#FFDAD6]">{error}</p>
          <button
            type="button"
            onClick={() => loadTrash()}
            className="rounded-xl bg-[#4268C5] text-white text-xs font-semibold px-4 py-2 cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : items.length > 0 ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
            {items.map((item) => {
              const retention = getRetentionInfo(item.purge_at);
              const isBusy = busyId === item.id;
              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#1E1F26] overflow-hidden shadow-xs flex flex-col"
                >
                  <MediaThumbnail
                    item={item}
                    selected={selectedSet.has(item.id)}
                    onSelect={(clicked) => toggleSelection(clicked?.id)}
                    onOpen={(clicked) => setSelectedMediaId(clicked?.id || null)}
                  />
                  <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                    <div>
                      <p className="text-xs font-medium text-[#202124] dark:text-[#E2E2EA] truncate">
                        {item.file_name}
                      </p>
                      <p className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
                        {retention.label}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleRestore(item)}
                        disabled={isBusy || deleting}
                        className="flex-1 rounded-lg border border-[#E8EAED] dark:border-[#2F313A] px-2.5 py-1.5 text-xs font-medium text-[#202124] dark:text-[#E2E2EA] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] disabled:opacity-50 cursor-pointer"
                      >
                        {isBusy ? 'Restoring...' : 'Restore'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(item)}
                        disabled={isBusy || deleting}
                        title="Permanently delete"
                        className="flex-1 rounded-lg bg-[#D93025] hover:bg-[#B3261E] text-white px-2.5 py-1.5 text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {pagination.hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#1A1B21] px-5 py-2.5 text-sm font-medium text-[#202124] dark:text-[#E2E2EA] cursor-pointer"
              >
                {loadingMore ? 'Loading...' : 'Load More'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <EmptyState
          icon="delete"
          title="Trash is empty"
          description="Deleted items remain in Trash for 48 hours before becoming eligible for permanent deletion."
          actionLabel="Browse Photos"
          onAction={() => navigate('/photos')}
        />
      )}

      <ConfirmationDialog
        open={bulkDeleteOpen}
        title="Delete selected items permanently?"
        message={`Permanently delete ${selectedCount} selected item${selectedCount === 1 ? '' : 's'} from your CLOUD PHOTOS library and Telegram storage? This action cannot be undone.`}
        confirmLabel="Permanently Delete"
        variant="danger"
        loading={bulkDeleting}
        onConfirm={handleConfirmBulkDelete}
        onCancel={() => !bulkDeleting && setBulkDeleteOpen(false)}
      />

      <ConfirmationDialog
        open={bulkRestoreOpen}
        title="Restore selected items?"
        message={`Restore ${selectedCount} selected item${selectedCount === 1 ? '' : 's'} back to your Photos library?`}
        confirmLabel="Restore"
        variant="primary"
        loading={bulkRestoring}
        onConfirm={handleConfirmBulkRestore}
        onCancel={() => !bulkRestoring && setBulkRestoreOpen(false)}
      />

      <ConfirmationDialog
        open={Boolean(deleteTarget)}
        title="Delete permanently?"
        message="This photo or video will be permanently deleted from your CLOUD PHOTOS library and Telegram storage. This action cannot be undone."
        confirmLabel="Permanently Delete"
        variant="danger"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />

      <MediaPreviewModal
        items={items}
        selectedId={selectedMediaId}
        onSelectId={setSelectedMediaId}
        onClose={() => setSelectedMediaId(null)}
      />
    </div>
  );
}
