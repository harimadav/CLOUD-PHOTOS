import { useCallback, useEffect, useState } from 'react';
import { GalleryToolbar } from '../components/gallery/GalleryToolbar';
import { DateGroup } from '../components/gallery/DateGroup';
import { EmptyState } from '../components/EmptyState';
import { UploadModal } from '../components/upload/UploadModal';
import { MediaPreviewModal } from '../components/gallery/MediaPreviewModal';
import { BulkSelectionToolbar } from '../components/BulkSelectionToolbar';
import { ConfirmationDialog } from '../components/ConfirmationDialog';
import { useBulkSelection } from '../hooks/useBulkSelection';
import { bulkDownloadMedia, bulkTrashMedia, fetchMediaList, groupMediaByDate } from '../services/mediaService';

export function PhotosPage() {
  const [timeline, setTimeline] = useState('Day');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedMediaId, setSelectedMediaId] = useState(null);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ hasMore: false, nextCursor: null });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const {
    selectedIds,
    selectedSet,
    selectedCount,
    toggleSelection,
    selectAll,
    clearSelection,
    pruneSelection,
  } = useBulkSelection();
  const [bulkTrashOpen, setBulkTrashOpen] = useState(false);
  const [bulkTrashing, setBulkTrashing] = useState(false);
  const [bulkDownloading, setBulkDownloading] = useState(false);

  const loadInitial = useCallback(async (signal) => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchMediaList({ limit: 50, signal });
      setItems(data.items || []);
      setPagination(data.pagination || { hasMore: false, nextCursor: null });
    } catch (err) {
      if (err?.code !== 'ABORTED') {
        setError(err?.message || 'Failed to load your media library.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadInitial(controller.signal);
    return () => controller.abort();
  }, [loadInitial]);

  async function handleLoadMore() {
    if (!pagination.hasMore || !pagination.nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await fetchMediaList({ limit: 50, cursor: pagination.nextCursor });
      setItems((prev) => {
        const existingIds = new Set(prev.map((i) => i.id));
        const fresh = (data.items || []).filter((i) => !existingIds.has(i.id));
        return [...prev, ...fresh];
      });
      setPagination(data.pagination || { hasMore: false, nextCursor: null });
    } catch (err) {
      setError(err?.message || 'Failed to load more media.');
    } finally {
      setLoadingMore(false);
    }
  }

  function handleUploadComplete(newMedia) {
    if (!newMedia?.id) return;
    setItems((prev) => (prev.some((i) => i.id === newMedia.id) ? prev : [newMedia, ...prev]));
  }

  async function handleBulkDownload() {
    if (bulkDownloading || selectedIds.length === 0) return;
    setBulkDownloading(true);
    setError('');
    try {
      await bulkDownloadMedia(selectedIds);
    } catch (err) {
      setError(err?.message || 'Failed to download selected items.');
    } finally {
      setBulkDownloading(false);
    }
  }

  async function handleConfirmBulkTrash() {
    if (bulkTrashing || selectedIds.length === 0) return;
    setBulkTrashing(true);
    setError('');
    try {
      const res = await bulkTrashMedia(selectedIds);
      const succeededSet = new Set(res.succeeded || []);
      setItems((prev) => {
        const next = prev.filter((i) => !succeededSet.has(i.id));
        pruneSelection(next.map((i) => i.id));
        return next;
      });
      if (res.failed?.length > 0) {
        setError(`Moved ${res.succeeded.length} item(s) to Trash. ${res.failed.length} failed.`);
      } else {
        clearSelection();
      }
      setBulkTrashOpen(false);
    } catch (err) {
      setError(err?.message || 'Failed to move selected items to Trash.');
      setBulkTrashOpen(false);
    } finally {
      setBulkTrashing(false);
    }
  }

  const dateGroups = groupMediaByDate(items, timeline);

  return (
    <div className="space-y-6">
      <GalleryToolbar
        timeline={timeline}
        onTimelineChange={setTimeline}
        onUploadClick={() => setUploadOpen(true)}
      />

      <BulkSelectionToolbar
        selectedCount={selectedCount}
        totalCount={items.length}
        onSelectAll={() => selectAll(items.map((i) => i.id))}
        onClear={clearSelection}
      >
        <button
          type="button"
          onClick={handleBulkDownload}
          disabled={bulkDownloading || bulkTrashing}
          className="rounded-xl bg-[#4268C5] hover:bg-[#3557AD] text-white text-xs font-semibold px-3.5 py-1.5 disabled:opacity-50 cursor-pointer"
        >
          {bulkDownloading ? 'Preparing ZIP...' : 'Download ZIP'}
        </button>
        <button
          type="button"
          onClick={() => setBulkTrashOpen(true)}
          disabled={bulkTrashing || bulkDownloading}
          className="rounded-xl bg-[#D93025] hover:bg-[#B3261E] text-white text-xs font-semibold px-3.5 py-1.5 disabled:opacity-50 cursor-pointer"
        >
          Move to Trash
        </button>
      </BulkSelectionToolbar>

      {loading ? (
        <div className="py-16 text-center text-sm text-[#5F6368] dark:text-[#9AA0A6]">
          Loading your photos and videos...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[#F5C2C0] dark:border-[#7A2E33] bg-[#FDECEC] dark:bg-[#5C1414]/40 p-6 text-center space-y-3">
          <p className="text-sm text-[#8C1D1A] dark:text-[#FFDAD6]">{error}</p>
          <button
            type="button"
            onClick={() => loadInitial()}
            className="rounded-xl bg-[#4268C5] text-white text-xs font-semibold px-4 py-2 cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : dateGroups.length > 0 ? (
        <div className="space-y-8">
          {dateGroups.map((group) => (
            <DateGroup
              key={group.label}
              label={group.label}
              items={group.items}
              timeline={timeline}
              selectedSet={selectedSet}
              onSelect={(item) => toggleSelection(item?.id)}
              onOpen={(item) => setSelectedMediaId(item?.id || null)}
            />
          ))}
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
          title="No photos or videos yet"
          description={`Timeline view: ${timeline}. Click Upload Photos & Videos to add media to your private library.`}
        />
      )}

      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploadComplete={handleUploadComplete}
      />

      <ConfirmationDialog
        open={bulkTrashOpen}
        title="Move selected items to Trash?"
        message={`Move ${selectedCount} selected item${selectedCount === 1 ? '' : 's'} to Trash? You can restore them within 48 hours.`}
        confirmLabel="Move to Trash"
        variant="danger"
        loading={bulkTrashing}
        onConfirm={handleConfirmBulkTrash}
        onCancel={() => !bulkTrashing && setBulkTrashOpen(false)}
      />

      <MediaPreviewModal
        items={items}
        selectedId={selectedMediaId}
        onSelectId={setSelectedMediaId}
        onFavoriteChange={(updated) =>
          setItems((prev) =>
            prev.map((i) => (i.id === updated.id ? { ...i, is_favorite: updated.is_favorite } : i))
          )
        }
        onTrash={(trashedId) => {
          setItems((prev) => {
            const next = prev.filter((i) => i.id !== trashedId);
            pruneSelection(next.map((i) => i.id));
            return next;
          });
        }}
        onClose={() => setSelectedMediaId(null)}
      />
    </div>
  );
}
