import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DateGroup } from '../components/gallery/DateGroup';
import { MediaPreviewModal } from '../components/gallery/MediaPreviewModal';
import { EmptyState } from '../components/EmptyState';
import { fetchMediaList, groupMediaByDate } from '../services/mediaService';

export function FavoritesPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ hasMore: false, nextCursor: null });
  const [selectedMediaId, setSelectedMediaId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const loadFavorites = useCallback(async (signal) => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchMediaList({ limit: 50, favorite: true, signal });
      setItems(data.items || []);
      setPagination(data.pagination || { hasMore: false, nextCursor: null });
    } catch (err) {
      if (err?.code !== 'ABORTED') {
        setError(err?.message || 'Failed to load your favorites.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadFavorites(controller.signal);
    return () => controller.abort();
  }, [loadFavorites]);

  async function handleLoadMore() {
    if (!pagination.hasMore || !pagination.nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await fetchMediaList({
        limit: 50,
        favorite: true,
        cursor: pagination.nextCursor,
      });
      setItems((prev) => {
        const existingIds = new Set(prev.map((i) => i.id));
        const fresh = (data.items || []).filter((i) => !existingIds.has(i.id));
        return [...prev, ...fresh];
      });
      setPagination(data.pagination || { hasMore: false, nextCursor: null });
    } catch (err) {
      setError(err?.message || 'Failed to load more favorites.');
    } finally {
      setLoadingMore(false);
    }
  }

  function handleFavoriteChange(updated) {
    if (!updated?.id) return;
    if (!updated.is_favorite) {
      setItems((prev) => prev.filter((i) => i.id !== updated.id));
      if (selectedMediaId === updated.id) {
        setSelectedMediaId(null);
      }
    } else {
      setItems((prev) =>
        prev.map((i) => (i.id === updated.id ? { ...i, is_favorite: updated.is_favorite } : i))
      );
    }
  }

  const dateGroups = groupMediaByDate(items);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#202124] dark:text-[#E2E2EA]">
          Favorites
        </h1>
        <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
          Quick access to your starred photos and videos.
        </p>
      </div>

      {loading ? (
        <div className="py-16 text-center text-sm text-[#5F6368] dark:text-[#9AA0A6]">
          Loading your favorites...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[#F5C2C0] dark:border-[#7A2E33] bg-[#FDECEC] dark:bg-[#5C1414]/40 p-6 text-center space-y-3">
          <p className="text-sm text-[#8C1D1A] dark:text-[#FFDAD6]">{error}</p>
          <button
            type="button"
            onClick={() => loadFavorites()}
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
              timeline="Day"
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
          icon="favorite"
          title="No favorites yet"
          description="Photos and videos you mark as favorites will appear here."
          actionLabel="Browse Photos"
          onAction={() => navigate('/photos')}
        />
      )}

      <MediaPreviewModal
        items={items}
        selectedId={selectedMediaId}
        onSelectId={setSelectedMediaId}
        onFavoriteChange={handleFavoriteChange}
        onClose={() => setSelectedMediaId(null)}
      />
    </div>
  );
}
