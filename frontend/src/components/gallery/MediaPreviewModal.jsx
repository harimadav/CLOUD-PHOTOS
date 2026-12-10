import { useEffect, useRef, useState } from 'react';
import { MaterialSymbolsIcon } from '../MaterialSymbolsIcon';
import {
  downloadOriginalMedia,
  fetchAuthenticatedContentBlobUrl,
  getAuthenticatedVideoStreamUrl,
  trashMedia,
  updateMediaFavorite,
} from '../../services/mediaService';

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.25;

function clampZoom(value) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(value.toFixed(2))));
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function getFileExtension(filename) {
  if (!filename || typeof filename !== 'string') return null;
  const idx = filename.lastIndexOf('.');
  if (idx <= 0 || idx === filename.length - 1) return null;
  return filename.slice(idx + 1).toUpperCase();
}

export function MediaPreviewModal({
  items = [],
  selectedId,
  onSelectId,
  onFavoriteChange,
  onTrash,
  onClose,
}) {
  const [blobUrl, setBlobUrl] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [togglingFavorite, setTogglingFavorite] = useState(false);
  const [trashing, setTrashing] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [error, setError] = useState('');
  const [showInfo, setShowInfo] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const videoRef = useRef(null);
  const viewportRef = useRef(null);
  const dragStartRef = useRef(null);
  const didDragRef = useRef(false);

  const currentIndex = items.findIndex((item) => item.id === selectedId);
  const currentItem = currentIndex >= 0 ? items[currentIndex] : null;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < items.length - 1;

  function resetView() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  useEffect(() => {
    if (!currentItem?.id) return undefined;

    const controller = new AbortController();
    const videoEl = videoRef.current;
    let objectUrl = null;

    setBlobUrl(null);
    setError('');
    setDownloadError('');
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setLoading(true);

    const loadPromise =
      currentItem.media_type === 'video'
        ? getAuthenticatedVideoStreamUrl(currentItem.id, controller.signal).then((url) => ({
            url,
            isBlob: false,
          }))
        : fetchAuthenticatedContentBlobUrl(currentItem.id, controller.signal).then(({ blobUrl: url }) => ({
            url,
            isBlob: true,
          }));

    loadPromise
      .then(({ url, isBlob }) => {
        if (controller.signal.aborted) {
          if (isBlob && url) URL.revokeObjectURL(url);
          return;
        }
        if (isBlob) objectUrl = url;
        setBlobUrl(url);
        setLoading(false);
      })
      .catch((err) => {
        if (err?.name === 'AbortError' || controller.signal.aborted) return;
        setError(err?.message || 'Failed to load media preview.');
        setLoading(false);
      });

    return () => {
      controller.abort();
      if (videoEl) {
        videoEl.pause();
        videoEl.removeAttribute('src');
      }
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [currentItem?.id, currentItem?.media_type]);

  useEffect(() => {
    if (!currentItem) return undefined;

    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        onClose?.();
      } else if (e.key === 'ArrowLeft' && hasPrev) {
        onSelectId?.(items[currentIndex - 1].id);
      } else if (e.key === 'ArrowRight' && hasNext) {
        onSelectId?.(items[currentIndex + 1].id);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentItem, currentIndex, hasPrev, hasNext, items, onClose, onSelectId]);

  if (!currentItem) return null;

  async function handleToggleFavorite() {
    if (!currentItem?.id || togglingFavorite) return;
    const prevValue = Boolean(currentItem.is_favorite);
    const nextValue = !prevValue;
    setTogglingFavorite(true);
    setDownloadError('');
    onFavoriteChange?.({ ...currentItem, is_favorite: nextValue });

    try {
      const updated = await updateMediaFavorite(currentItem.id, nextValue);
      if (updated) {
        onFavoriteChange?.(updated);
      }
    } catch (err) {
      onFavoriteChange?.({ ...currentItem, is_favorite: prevValue });
      setDownloadError(err?.message || 'Failed to update favorite status.');
    } finally {
      setTogglingFavorite(false);
    }
  }

  async function handleMoveToTrash() {
    if (!currentItem?.id || trashing || !onTrash) return;
    setTrashing(true);
    setDownloadError('');
    try {
      await trashMedia(currentItem.id);
      onTrash(currentItem.id);
      onClose?.();
    } catch (err) {
      setDownloadError(err?.message || 'Failed to move item to Trash.');
    } finally {
      setTrashing(false);
    }
  }

  async function handleDownload() {
    if (!currentItem?.id || downloading) return;
    setDownloading(true);
    setDownloadError('');
    try {
      await downloadOriginalMedia(currentItem.id, currentItem.file_name);
    } catch (err) {
      setDownloadError(err?.message || 'Failed to download media.');
    } finally {
      setDownloading(false);
    }
  }

  function handleWheel(e) {
    if (!blobUrl || loading || error) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
    setZoom((prev) => {
      const next = clampZoom(prev + delta);
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  }

  function handleMouseDown(e) {
    if (e.button !== 0 || zoom <= 1) return;
    didDragRef.current = false;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  }

  function handleMouseMove(e) {
    if (!isDragging || !dragStartRef.current) return;
    didDragRef.current = true;
    const maxOffset = 400 * zoom;
    const nextX = Math.max(-maxOffset, Math.min(maxOffset, e.clientX - dragStartRef.current.x));
    const nextY = Math.max(-maxOffset, Math.min(maxOffset, e.clientY - dragStartRef.current.y));
    setPan({ x: nextX, y: nextY });
  }

  function handleMouseUp() {
    setIsDragging(false);
    dragStartRef.current = null;
  }

  function handleImageClick() {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    if (zoom > 1) {
      resetView();
    } else {
      setZoom(2);
    }
  }

  function handleFullscreen() {
    const el = viewportRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  }

  const formattedSize = formatBytes(currentItem.file_size);
  const extension = getFileExtension(currentItem.file_name);
  const formattedDate = currentItem.created_at
    ? new Date(currentItem.created_at).toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={currentItem.file_name || 'Media Preview'}
      className="fixed inset-0 z-50 bg-black/95 text-white flex flex-col"
    >
      {/* Persistent Top Toolbar (outside overflow-hidden media layer) */}
      <div className="relative z-20 flex items-center justify-between px-4 py-3 border-b border-white/10 bg-black/80 shrink-0">
        <div className="min-w-0 flex items-center gap-3">
          <span className="truncate text-sm font-medium text-white/90">
            {currentItem.file_name || 'Untitled media'}
          </span>
          <span className="text-xs text-white/50 shrink-0">
            {currentIndex + 1} / {items.length}
          </span>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <div className="hidden sm:flex items-center gap-1 mr-1">
            <button
              type="button"
              onClick={() =>
                setZoom((z) => {
                  const next = clampZoom(z - ZOOM_STEP);
                  if (next === 1) setPan({ x: 0, y: 0 });
                  return next;
                })
              }
              aria-label="Zoom out"
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <MaterialSymbolsIcon name="zoom_out" size={18} />
            </button>
            <button
              type="button"
              onClick={resetView}
              aria-label="Reset zoom"
              className="px-2 py-1 rounded-lg text-xs text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
              aria-label="Zoom in"
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <MaterialSymbolsIcon name="zoom_in" size={18} />
            </button>
            <button
              type="button"
              onClick={handleFullscreen}
              aria-label="Toggle fullscreen"
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <MaterialSymbolsIcon name="fullscreen" size={18} />
            </button>
          </div>

          {currentItem.status !== 'trashed' && (
            <>
              <button
                type="button"
                onClick={handleToggleFavorite}
                disabled={togglingFavorite}
                aria-label={currentItem.is_favorite ? 'Remove from favorites' : 'Add to favorites'}
                title={currentItem.is_favorite ? 'Remove from favorites' : 'Add to favorites'}
                className={`p-2 rounded-lg hover:bg-white/10 disabled:opacity-50 cursor-pointer ${
                  currentItem.is_favorite ? 'text-[#F28B82]' : 'text-white/80 hover:text-white'
                }`}
              >
                <MaterialSymbolsIcon
                  name="favorite"
                  size={20}
                  filled={Boolean(currentItem.is_favorite)}
                />
              </button>
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                aria-label="Download original media"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-white/10 hover:bg-white/20 disabled:opacity-50 cursor-pointer"
              >
                <MaterialSymbolsIcon name="download" size={18} />
                <span className="hidden sm:inline">{downloading ? 'Downloading...' : 'Download'}</span>
              </button>
            </>
          )}
          {onTrash && (
            <button
              type="button"
              onClick={handleMoveToTrash}
              disabled={trashing}
              aria-label="Move to Trash"
              title="Move to Trash"
              className="p-2 rounded-lg text-white/80 hover:text-[#F28B82] hover:bg-white/10 disabled:opacity-50 cursor-pointer"
            >
              <MaterialSymbolsIcon name="delete" size={20} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowInfo((v) => !v)}
            aria-label="Toggle media information"
            className="p-2 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <MaterialSymbolsIcon name="info" size={20} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="p-2 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <MaterialSymbolsIcon name="close" size={22} />
          </button>
        </div>
      </div>

      {downloadError && (
        <div className="relative z-20 px-4 py-2 bg-red-950/80 border-b border-red-400/30 text-xs text-red-200 text-center shrink-0">
          {downloadError}
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <div
          ref={viewportRef}
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          className={`relative flex-1 min-h-0 overflow-hidden flex items-center justify-center p-4 sm:p-8 ${
            zoom > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : ''
          }`}
        >
          {hasPrev && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectId?.(items[currentIndex - 1].id);
              }}
              aria-label="Previous media"
              className="absolute left-3 sm:left-5 z-20 h-10 w-10 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
            >
              <MaterialSymbolsIcon name="chevron_left" size={26} />
            </button>
          )}

          {loading ? (
            <div className="flex flex-col items-center gap-2 text-white/70">
              <div className="h-8 w-8 rounded-full border-2 border-white/30 border-t-white animate-spin" />
              <span className="text-xs">Loading original media...</span>
            </div>
          ) : error ? (
            <div className="max-w-md rounded-xl border border-red-400/30 bg-red-950/60 px-5 py-4 text-center space-y-2">
              <p className="text-sm text-red-200">{error}</p>
            </div>
          ) : blobUrl && currentItem.media_type === 'video' ? (
            <div
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              }}
              className="max-h-full max-w-full flex items-center justify-center transition-transform duration-150"
            >
              <video
                ref={videoRef}
                key={currentItem.id}
                src={blobUrl}
                crossOrigin="use-credentials"
                controls
                playsInline
                preload="metadata"
                onError={() => setError('This video format is not supported by your browser.')}
                className="max-h-[75vh] max-w-full rounded-lg"
              />
            </div>
          ) : blobUrl ? (
            <img
              key={currentItem.id}
              src={blobUrl}
              alt={currentItem.file_name || 'Media preview'}
              onClick={handleImageClick}
              onError={() => setError('Unable to display this image.')}
              draggable={false}
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              }}
              className={`max-h-full max-w-full object-contain select-none transition-transform duration-150 ${
                zoom === 1 ? 'cursor-zoom-in' : ''
              }`}
            />
          ) : null}

          {hasNext && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectId?.(items[currentIndex + 1].id);
              }}
              aria-label="Next media"
              className="absolute right-3 sm:right-5 z-20 h-10 w-10 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
            >
              <MaterialSymbolsIcon name="chevron_right" size={26} />
            </button>
          )}
        </div>

        {/* Media Information Panel */}
        {showInfo && (
          <aside className="relative z-20 w-full lg:w-72 shrink-0 border-t lg:border-t-0 lg:border-l border-white/10 bg-black/40 p-4 space-y-3 overflow-y-auto">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white/60">
              Details
            </h3>
            <dl className="space-y-2.5 text-xs">
              {currentItem.file_name && (
                <div>
                  <dt className="text-white/50">Filename</dt>
                  <dd className="text-white/90 break-all">{currentItem.file_name}</dd>
                </div>
              )}
              {currentItem.media_type && (
                <div>
                  <dt className="text-white/50">Media type</dt>
                  <dd className="text-white/90 capitalize">{currentItem.media_type}</dd>
                </div>
              )}
              {formattedSize && (
                <div>
                  <dt className="text-white/50">File size</dt>
                  <dd className="text-white/90">{formattedSize}</dd>
                </div>
              )}
              {currentItem.mime_type && (
                <div>
                  <dt className="text-white/50">MIME type</dt>
                  <dd className="text-white/90">{currentItem.mime_type}</dd>
                </div>
              )}
              {extension && (
                <div>
                  <dt className="text-white/50">Extension</dt>
                  <dd className="text-white/90">{extension}</dd>
                </div>
              )}
              {formattedDate && (
                <div>
                  <dt className="text-white/50">Uploaded</dt>
                  <dd className="text-white/90">{formattedDate}</dd>
                </div>
              )}
            </dl>
          </aside>
        )}
      </div>
    </div>
  );
}
