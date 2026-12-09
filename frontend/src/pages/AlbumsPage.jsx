import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState } from '../components/EmptyState';
import { MaterialSymbolsIcon } from '../components/MaterialSymbolsIcon';
import { createAlbum, fetchAlbums } from '../services/albumService';
import { fetchAuthenticatedThumbnailBlobUrl } from '../services/mediaService';

const MAX_ALBUM_NAME_LENGTH = 120;
const MAX_ALBUM_DESCRIPTION_LENGTH = 500;

function AlbumCover({ coverMediaId, albumName }) {
  const [blobUrl, setBlobUrl] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!coverMediaId) return undefined;
    const controller = new AbortController();
    let objectUrl = null;

    fetchAuthenticatedThumbnailBlobUrl(coverMediaId, controller.signal)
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
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [coverMediaId]);

  if (blobUrl && !failed) {
    return (
      <img
        src={blobUrl}
        alt={albumName || 'Album cover'}
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    );
  }

  return (
    <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-[#747684] dark:text-[#9AA0A6]">
      <MaterialSymbolsIcon name="photo_album" size={32} />
      <span className="text-[11px] font-medium">Empty album</span>
    </div>
  );
}

export function AlbumsPage() {
  const navigate = useNavigate();
  const [albums, setAlbums] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState('');
  const [creating, setCreating] = useState(false);

  const loadAlbums = useCallback(async (signal) => {
    setLoading(true);
    setError('');
    try {
      const list = await fetchAlbums({ signal });
      setAlbums(list);
    } catch (err) {
      if (err?.code !== 'ABORTED') {
        setError(err?.message || 'Failed to load albums.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadAlbums(controller.signal);
    return () => controller.abort();
  }, [loadAlbums]);

  function openCreateModal() {
    setName('');
    setDescription('');
    setFormError('');
    setCreateOpen(true);
  }

  async function handleCreateSubmit(e) {
    e.preventDefault();
    if (creating) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Album name is required.');
      return;
    }
    if (trimmedName.length > MAX_ALBUM_NAME_LENGTH) {
      setFormError(`Album name must be at most ${MAX_ALBUM_NAME_LENGTH} characters.`);
      return;
    }
    const trimmedDesc = description.trim();
    if (trimmedDesc.length > MAX_ALBUM_DESCRIPTION_LENGTH) {
      setFormError(`Description must be at most ${MAX_ALBUM_DESCRIPTION_LENGTH} characters.`);
      return;
    }

    setCreating(true);
    setFormError('');
    try {
      const created = await createAlbum({
        name: trimmedName,
        description: trimmedDesc || null,
      });
      if (created) {
        setAlbums((prev) => [created, ...prev]);
      }
      setCreateOpen(false);
    } catch (err) {
      setFormError(err?.message || 'Failed to create album.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#202124] dark:text-[#E2E2EA]">
            Albums
          </h1>
          <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
            Organize your photos and videos into private albums.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 rounded-xl bg-[#4268C5] hover:bg-[#3557AD] dark:bg-[#5277D8] text-white text-sm font-semibold px-4 py-2.5 cursor-pointer whitespace-nowrap"
        >
          <MaterialSymbolsIcon name="create_new_folder" size={18} />
          <span>Create Album</span>
        </button>
      </div>

      {loading ? (
        <div className="py-16 text-center text-sm text-[#5F6368] dark:text-[#9AA0A6]">
          Loading your albums...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[#F5C2C0] dark:border-[#7A2E33] bg-[#FDECEC] dark:bg-[#5C1414]/40 p-6 text-center space-y-3">
          <p className="text-sm text-[#8C1D1A] dark:text-[#FFDAD6]">{error}</p>
          <button
            type="button"
            onClick={() => loadAlbums()}
            className="rounded-xl bg-[#4268C5] text-white text-xs font-semibold px-4 py-2 cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : albums.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {albums.map((album) => (
            <button
              type="button"
              key={album.id}
              onClick={() => navigate(`/albums/${album.id}`)}
              className="text-left rounded-2xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#1E1F26] overflow-hidden shadow-xs hover:border-[#4268C5] dark:hover:border-[#B3C5FF] transition duration-120 cursor-pointer"
            >
              <div className="aspect-[4/3] bg-[#F1F3F6] dark:bg-[#252730]">
                <AlbumCover coverMediaId={album.cover_media_id} albumName={album.name} />
              </div>
              <div className="p-4 space-y-1">
                <h2 className="text-sm font-semibold text-[#202124] dark:text-[#E2E2EA] truncate">
                  {album.name}
                </h2>
                {album.description && (
                  <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] line-clamp-2">
                    {album.description}
                  </p>
                )}
                <p className="text-xs text-[#747684] dark:text-[#8E919E] pt-1">
                  {album.media_count === 1 ? '1 item' : `${album.media_count || 0} items`}
                </p>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <EmptyState
          icon="photo_album"
          title="No albums yet"
          description="Create an album to group your photos and videos without duplicating files."
          actionLabel="Create Album"
          onAction={openCreateModal}
        />
      )}

      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Album"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateSubmit}
            className="w-full max-w-md rounded-2xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#1E1F26] shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#202124] dark:text-[#E2E2EA]">
                Create Album
              </h2>
              <button
                type="button"
                onClick={() => !creating && setCreateOpen(false)}
                aria-label="Close create album dialog"
                className="p-1.5 rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] cursor-pointer"
              >
                <MaterialSymbolsIcon name="close" size={20} />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl border border-[#F5C2C0] dark:border-[#7A2E33] bg-[#FDECEC] dark:bg-[#5C1414]/40 px-3.5 py-2.5 text-xs text-[#8C1D1A] dark:text-[#FFDAD6]">
                {formError}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="album-name-input"
                className="block text-xs font-medium text-[#202124] dark:text-[#E2E2EA]"
              >
                Album name
              </label>
              <input
                id="album-name-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={MAX_ALBUM_NAME_LENGTH}
                placeholder="e.g. Summer Trip"
                autoFocus
                className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#15161B] px-3.5 py-2 text-sm text-[#202124] dark:text-[#E2E2EA] focus:outline-none focus:ring-2 focus:ring-[#4268C5]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="album-desc-input"
                className="block text-xs font-medium text-[#202124] dark:text-[#E2E2EA]"
              >
                Description (optional)
              </label>
              <textarea
                id="album-desc-input"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={MAX_ALBUM_DESCRIPTION_LENGTH}
                placeholder="Add a short description..."
                className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#15161B] px-3.5 py-2 text-sm text-[#202124] dark:text-[#E2E2EA] focus:outline-none focus:ring-2 focus:ring-[#4268C5] resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                disabled={creating}
                className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] px-4 py-2 text-sm font-medium text-[#202124] dark:text-[#E2E2EA] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="rounded-xl bg-[#4268C5] hover:bg-[#3557AD] text-white text-sm font-semibold px-4 py-2 disabled:opacity-50 cursor-pointer"
              >
                {creating ? 'Creating...' : 'Create Album'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
