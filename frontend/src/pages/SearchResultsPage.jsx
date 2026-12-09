import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { MediaPreviewModal } from '../components/gallery/MediaPreviewModal';
import { MediaThumbnail } from '../components/gallery/MediaThumbnail';
import { BulkSelectionToolbar } from '../components/BulkSelectionToolbar';
import { useBulkSelection } from '../hooks/useBulkSelection';
import { SearchEmptyState } from '../components/search/SearchEmptyState';
import { SearchFilterChips } from '../components/search/SearchFilterChips';
import { fetchMediaList } from '../services/mediaService';
import { parseSearchQuery } from '../utils/searchQueryParser';

function mapFilterToMediaType(filter) {
  if (filter === 'Photos') return 'photo';
  if (filter === 'Videos') return 'video';
  return null;
}

export function SearchResultsPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const query = (searchParams.get('q') || '').trim();
  const [filter, setFilter] = useState('All');
  const [year, setYear] = useState('');
  const [month, setMonth] = useState('');
  const [day, setDay] = useState('');
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ hasMore: false, nextCursor: null });
  const [selectedMediaId, setSelectedMediaId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const {
    selectedSet,
    selectedCount,
    toggleSelection,
    selectAll,
    clearSelection,
    pruneSelection,
  } = useBulkSelection();

  useEffect(() => {
    clearSelection();
  }, [query, filter, year, month, day, clearSelection]);

  const parsedQuery = parseSearchQuery(query);
  const effectiveYear = year || parsedQuery.year || null;
  const effectiveMonth = month || (year ? null : parsedQuery.month) || null;
  const effectiveDay = day || (year ? null : parsedQuery.day) || null;
  const effectiveSearch = parsedQuery.search || null;

  const hasSearchCriteria = Boolean(effectiveSearch || effectiveYear);

  const loadSearch = useCallback(
    async (signal) => {
      if (!hasSearchCriteria) {
        setItems([]);
        setPagination({ hasMore: false, nextCursor: null });
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const data = await fetchMediaList({
          limit: 50,
          search: effectiveSearch,
          mediaType: mapFilterToMediaType(filter),
          year: effectiveYear,
          month: effectiveMonth,
          day: effectiveDay,
          signal,
        });
        setItems(data.items || []);
        setPagination(data.pagination || { hasMore: false, nextCursor: null });
      } catch (err) {
        if (err?.code !== 'ABORTED') {
          setError(err?.message || 'Failed to search media.');
        }
      } finally {
        setLoading(false);
      }
    },
    [hasSearchCriteria, effectiveSearch, filter, effectiveYear, effectiveMonth, effectiveDay]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadSearch(controller.signal);
    return () => controller.abort();
  }, [loadSearch]);

  async function handleLoadMore() {
    if (!pagination.hasMore || !pagination.nextCursor || loadingMore || !hasSearchCriteria) return;
    setLoadingMore(true);
    try {
      const data = await fetchMediaList({
        limit: 50,
        search: effectiveSearch,
        mediaType: mapFilterToMediaType(filter),
        year: effectiveYear,
        month: effectiveMonth,
        day: effectiveDay,
        cursor: pagination.nextCursor,
      });
      setItems((prev) => {
        const existingIds = new Set(prev.map((i) => i.id));
        const fresh = (data.items || []).filter((i) => !existingIds.has(i.id));
        return [...prev, ...fresh];
      });
      setPagination(data.pagination || { hasMore: false, nextCursor: null });
    } catch (err) {
      setError(err?.message || 'Failed to load more results.');
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#202124] dark:text-[#E2E2EA]">
            Search Results
          </h1>
          <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
            {query
              ? `Showing ${items.length} result${items.length === 1 ? '' : 's'} for "${query}"`
              : 'Enter a filename to search your photos and videos.'}
          </p>
        </div>

        {query && (
          <button
            type="button"
            onClick={() => navigate('/photos')}
            className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#1A1B21] px-3.5 py-2 text-xs font-semibold text-[#202124] dark:text-[#E2E2EA] cursor-pointer"
          >
            Clear search
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SearchFilterChips activeFilter={filter} onChange={setFilter} />

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by year"
            value={year}
            onChange={(e) => {
              setYear(e.target.value);
              setMonth('');
              setDay('');
            }}
            className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#1A1B21] px-3 py-1.5 text-xs text-[#202124] dark:text-[#E2E2EA]"
          >
            <option value="">All years</option>
            {[2026, 2025, 2024, 2023].map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by month"
            value={month}
            disabled={!year}
            onChange={(e) => {
              setMonth(e.target.value);
              setDay('');
            }}
            className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#1A1B21] px-3 py-1.5 text-xs text-[#202124] dark:text-[#E2E2EA] disabled:opacity-50"
          >
            <option value="">All months</option>
            {[
              'January',
              'February',
              'March',
              'April',
              'May',
              'June',
              'July',
              'August',
              'September',
              'October',
              'November',
              'December',
            ].map((mName, idx) => (
              <option key={mName} value={String(idx + 1)}>
                {mName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by day"
            value={day}
            disabled={!year || !month}
            onChange={(e) => setDay(e.target.value)}
            className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#1A1B21] px-3 py-1.5 text-xs text-[#202124] dark:text-[#E2E2EA] disabled:opacity-50"
          >
            <option value="">All days</option>
            {year &&
              month &&
              Array.from(
                { length: new Date(Number(year), Number(month), 0).getDate() },
                (_, i) => i + 1
              ).map((d) => (
                <option key={d} value={String(d)}>
                  {d}
                </option>
              ))}
          </select>

          {(year || month || day) && (
            <button
              type="button"
              onClick={() => {
                setYear('');
                setMonth('');
                setDay('');
              }}
              className="text-xs font-medium text-[#4268C5] dark:text-[#B3C5FF] hover:underline cursor-pointer"
            >
              Clear date
            </button>
          )}
        </div>
      </div>

      <BulkSelectionToolbar
        selectedCount={selectedCount}
        totalCount={items.length}
        onSelectAll={() => selectAll(items.map((i) => i.id))}
        onClear={clearSelection}
      />

      {loading ? (
        <div className="py-16 text-center text-sm text-[#5F6368] dark:text-[#9AA0A6]">
          Searching your library...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[#F5C2C0] dark:border-[#7A2E33] bg-[#FDECEC] dark:bg-[#5C1414]/40 p-6 text-center space-y-3">
          <p className="text-sm text-[#8C1D1A] dark:text-[#FFDAD6]">{error}</p>
          <button
            type="button"
            onClick={() => loadSearch()}
            className="rounded-xl bg-[#4268C5] text-white text-xs font-semibold px-4 py-2 cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : items.length > 0 ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
            {items.map((item) => (
              <MediaThumbnail
                key={item.id}
                item={item}
                selected={selectedSet.has(item.id)}
                onSelect={(clicked) => toggleSelection(clicked?.id)}
                onOpen={(clicked) => setSelectedMediaId(clicked?.id || null)}
              />
            ))}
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
        <SearchEmptyState query={query} />
      )}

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
