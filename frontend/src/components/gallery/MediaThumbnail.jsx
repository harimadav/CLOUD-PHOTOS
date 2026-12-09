import { useEffect, useState } from 'react';
import { MaterialSymbolsIcon } from '../MaterialSymbolsIcon';
import {
  fetchAuthenticatedContentBlobUrl,
  fetchAuthenticatedThumbnailBlobUrl,
} from '../../services/mediaService';

export function MediaThumbnail({ item, selected = false, onSelect, onOpen }) {
  const [blobUrl, setBlobUrl] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!item?.id) return undefined;

    const controller = new AbortController();
    let objectUrl = null;

    if (item.media_type === 'video') {
      fetchAuthenticatedContentBlobUrl(item.id, controller.signal)
        .then(({ blobUrl: videoUrl }) => {
          if (controller.signal.aborted) {
            if (videoUrl) URL.revokeObjectURL(videoUrl);
            return;
          }
          const video = document.createElement('video');
          video.muted = true;
          video.playsInline = true;
          video.preload = 'metadata';
          video.src = videoUrl;

          const cleanupVideo = () => {
            video.removeAttribute('src');
            video.load();
            URL.revokeObjectURL(videoUrl);
          };

          video.onloadeddata = () => {
            if (controller.signal.aborted) {
              cleanupVideo();
              return;
            }
            video.currentTime = Math.min(0.5, (video.duration || 0) / 2);
          };

          video.onseeked = () => {
            if (controller.signal.aborted) {
              cleanupVideo();
              return;
            }
            try {
              const canvas = document.createElement('canvas');
              canvas.width = video.videoWidth || 320;
              canvas.height = video.videoHeight || 180;
              const ctx = canvas.getContext('2d');
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              canvas.toBlob(
                (thumbBlob) => {
                  cleanupVideo();
                  if (controller.signal.aborted || !thumbBlob) {
                    setFailed(true);
                    return;
                  }
                  objectUrl = URL.createObjectURL(thumbBlob);
                  setBlobUrl(objectUrl);
                },
                'image/jpeg',
                0.8
              );
            } catch {
              cleanupVideo();
              setFailed(true);
            }
          };

          video.onerror = () => {
            cleanupVideo();
            if (!controller.signal.aborted) setFailed(true);
          };
        })
        .catch((err) => {
          if (err?.name !== 'AbortError') {
            setFailed(true);
          }
        });

      return () => {
        controller.abort();
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
        }
      };
    }

    fetchAuthenticatedThumbnailBlobUrl(item.id, controller.signal)
      .then((url) => {
        if (controller.signal.aborted) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        if (url) {
          objectUrl = url;
          setBlobUrl(url);
        } else {
          setFailed(true);
        }
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') {
          setFailed(true);
        }
      });

    return () => {
      controller.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [item?.id, item?.media_type]);

  return (
    <div
      className={`group relative aspect-square rounded-lg overflow-hidden bg-[#F1F3F6] dark:bg-[#1E1F26] border transition duration-120 ${
        selected
          ? 'border-[#4268C5] dark:border-[#B3C5FF] ring-2 ring-[#4268C5] dark:ring-[#B3C5FF]'
          : 'border-transparent hover:border-[#E8EAED] dark:hover:border-[#2F313A]'
      }`}
    >
      <button
        type="button"
        onClick={() => onOpen?.(item)}
        className="w-full h-full block focus:outline-none cursor-pointer"
        aria-label={item?.file_name || 'Open media item'}
      >
        {blobUrl && !failed ? (
          <>
            <img
              src={blobUrl}
              alt={item.file_name || ''}
              loading="lazy"
              onError={() => setFailed(true)}
              className="w-full h-full object-cover"
            />
            {item?.media_type === 'video' && (
              <span className="absolute bottom-2 right-2 h-7 w-7 rounded-full bg-black/60 text-white flex items-center justify-center pointer-events-none">
                <MaterialSymbolsIcon name="play_arrow" size={18} />
              </span>
            )}
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-[#747684] dark:text-[#9AA0A6]">
            <MaterialSymbolsIcon
              name={item?.media_type === 'video' ? 'videocam' : 'image'}
              size={28}
            />
            {item?.media_type === 'video' && (
              <span className="text-[11px] font-medium">Video</span>
            )}
          </div>
        )}
      </button>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSelect?.(item);
        }}
        aria-label={selected ? 'Deselect item' : 'Select item'}
        className={`absolute top-2 left-2 h-6 w-6 rounded-full flex items-center justify-center transition duration-120 cursor-pointer ${
          selected
            ? 'bg-[#4268C5] text-white opacity-100'
            : 'bg-black/40 text-white opacity-0 group-hover:opacity-100'
        }`}
      >
        <MaterialSymbolsIcon name={selected ? 'check' : 'radio_button_unchecked'} size={16} />
      </button>
    </div>
  );
}
