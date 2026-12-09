import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MediaViewerToolbar } from './MediaViewerToolbar';
import { MediaNavigationControls } from './MediaNavigationControls';
import { MediaZoomControls } from './MediaZoomControls';
import { MediaInformationPanel } from './MediaInformationPanel';
import { MaterialSymbolsIcon } from '../MaterialSymbolsIcon';

export function MediaPreviewModal({ items = [] }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const previewId = searchParams.get('preview');
  const [showInfo, setShowInfo] = useState(true);
  const [zoom, setZoom] = useState(1);

  const currentIndex = items.findIndex((i) => i.id === previewId);
  const currentItem = currentIndex >= 0 ? items[currentIndex] : null;

  function closeModal() {
    const next = new URLSearchParams(searchParams);
    next.delete('preview');
    setSearchParams(next);
  }

  useEffect(() => {
    if (!previewId) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!previewId) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Media preview"
      className="fixed inset-0 z-50 bg-[#121319] flex flex-col"
    >
      <MediaViewerToolbar
        onClose={closeModal}
        showInfo={showInfo}
        onToggleInfo={() => setShowInfo((prev) => !prev)}
      />

      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        <div className="relative flex-1 flex items-center justify-center p-4 overflow-hidden">
          {currentItem?.url ? (
            <img
              src={currentItem.url}
              alt={currentItem.file_name || 'Media preview'}
              style={{ transform: `scale(${zoom})` }}
              className="max-h-full max-w-full object-contain transition-transform duration-120"
            />
          ) : (
            <div className="text-center text-[#9AA0A6] space-y-2 max-w-sm">
              <MaterialSymbolsIcon name="hide_image" size={40} />
              <p className="text-sm font-medium text-[#E2E2EA]">Media preview unavailable</p>
              <p className="text-xs">
                Media retrieval from Telegram will be enabled in Phase 8.
              </p>
            </div>
          )}

          <MediaNavigationControls
            hasPrev={currentIndex > 0}
            hasNext={currentIndex >= 0 && currentIndex < items.length - 1}
            onPrev={() => {
              if (currentIndex > 0) {
                setSearchParams({ preview: items[currentIndex - 1].id });
              }
            }}
            onNext={() => {
              if (currentIndex >= 0 && currentIndex < items.length - 1) {
                setSearchParams({ preview: items[currentIndex + 1].id });
              }
            }}
          />

          <div className="absolute bottom-4 left-1/2 -translate-x-1/2">
            <MediaZoomControls
              zoom={zoom}
              onZoomIn={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
              onZoomOut={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
              onReset={() => setZoom(1)}
            />
          </div>
        </div>

        {showInfo && <MediaInformationPanel item={currentItem} />}
      </div>
    </div>
  );
}
