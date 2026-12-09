import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ConfirmationDialog } from '../components/ConfirmationDialog';
import { EmptyState } from '../components/EmptyState';
import { MediaPreviewModal } from '../components/gallery/MediaPreviewModal';
import { MediaThumbnail } from '../components/gallery/MediaThumbnail';
import { MaterialSymbolsIcon } from '../components/MaterialSymbolsIcon';
import {
  addMediaToAlbum,
  deleteAlbum,
  fetchAlbumById,
  removeMediaFromAlbum,
  updateAlbum,
} from '../services/albumService';
import { fetchMediaList } from '../services/mediaService';

const MAX_ALBUM_NAME_LENGTH = 120;
const MAX_ALBUM_DESCRIPTION_LENGTH = 500;

export function AlbumDetailPage() {
  const { id: albumId } = useParams();
  const navigate = useNavigate();

  const [album, setAlbum] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedMediaId, setSelectedMediaId] = useState(null);

  const [addOpen, setAddOpen] = useState(false);
  const [libraryItems, setLibraryItems] = useState([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [selectedToAdd, setSelectedToAdd] = useState(new Set());
  const [adding, setAdding] = useState(false);
  const [addFeedback, setAddFeedback] = useState('');

  const [removeTarget, setRemoveTarget] = useState(null);
  const [removing, setRemoving] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadAlbum = useCallback(
    async (signal) => {
      if (!albumId) return;
      setLoading(true);
      setError('');
      try {
        const data = await fetchAlbumById(albumId, { signal });
        setAlbum(data.album || null);
        setItems(data.items || []);
      } catch (err) {
        if (err?.code !== 'ABORTED') {
          setError(err?.message || 'Failed to load album.');
        }
      } finally {
        setLoading(false);
      }
    },
    [albumId]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadAlbum(controller.signal);
    return () => controller.abort();
  }, [loadAlbum]);

  async function openAddModal() {
    setAddOpen(true);
    setSelectedToAdd(new Set());
    setAddFeedback('');
    setLoadingLibrary(true);
    try {
      const data = await fetchMediaList({ limit: 50 });
      const existingIds = new Set(items.map((i) => i.id));
      setLibraryItems((data.items || []).filter((m) => !existingIds.has(m.id)));
    } catch (err) {
      setAddFeedback(err?.message || 'Failed to load your media library.');
    } finally {
      setLoadingLibrary(false);
    }
  }

  function toggleSelect(mediaId) {
    setSelectedToAdd((prev) => {
      const next = new Set(prev);
      if (next.has(mediaId)) next.delete(mediaId);
      else next.add(mediaId);
      return next;
    });
  }

  function handleSelectAll() {
    if (selectedToAdd.size === libraryItems.length) {
      setSelectedToAdd(new Set());
    } else {
      setSelectedToAdd(new Set(libraryItems.map((m) => m.id)));
    }
  }

  async function handleConfirmAdd() {
    if (adding || selectedToAdd.size === 0) return;
    setAdding(true);
    setAddFeedback('');
    try {
      const res = await addMediaToAlbum(albumId, Array.from(selectedToAdd));
      await loadAlbum();
      if (res.invalidIds?.length > 0) {
        setAddFeedback(
          `Added ${res.addedCount} item(s). ${res.invalidIds.length} item(s) could not be added.`
        );
      } else {
        setAddOpen(false);
      }
    } catch (err) {
      setAddFeedback(err?.message || 'Failed to add media to album.');
    } finally {
      setAdding(false);
    }
  }

  async function handleConfirmRemove() {
    if (!removeTarget || removing) return;
    setRemoving(true);
    try {
      await removeMediaFromAlbum(albumId, removeTarget.id);
      setItems((prev) => prev.filter((i) => i.id !== removeTarget.id));
      setAlbum((prev) =>
        prev ? { ...prev, media_count: Math.max(0, (prev.media_count || 1) - 1) } : prev
      );
      setRemoveTarget(null);
    } catch (err) {
      setError(err?.message || 'Failed to remove media from album.');
      setRemoveTarget(null);
    } finally {
      setRemoving(false);
    }
  }

  function openEditModal() {
    if (!album) return;
    setEditName(album.name || '');
    setEditDescription(album.description || '');
    setEditError('');
    setEditOpen(true);
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (savingEdit) return;

    const trimmedName = editName.trim();
    if (!trimmedName) {
      setEditError('Album name is required.');
      return;
    }
    if (trimmedName.length > MAX_ALBUM_NAME_LENGTH) {
      setEditError(`Album name must be at most ${MAX_ALBUM_NAME_LENGTH} characters.`);
      return;
    }
    const trimmedDesc = editDescription.trim();
    if (trimmedDesc.length > MAX_ALBUM_DESCRIPTION_LENGTH) {
      setEditError(`Description must be at most ${MAX_ALBUM_DESCRIPTION_LENGTH} characters.`);
      return;
    }

    setSavingEdit(true);
    setEditError('');
    try {
      const updated = await updateAlbum(albumId, {
        name: trimmedName,
        description: trimmedDesc || null,
      });
      if (updated) {
        setAlbum((prev) => ({
          ...prev,
          name: updated.name,
          description: updated.description,
          updated_at: updated.updated_at,
        }));
      }
      setEditOpen(false);
    } catch (err) {
      setEditError(err?.message || 'Failed to update album.');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (deleting) return;
    setDeleting(true);
    try {
      await deleteAlbum(albumId);
      navigate('/albums', { replace: true });
    } catch (err) {
      setError(err?.message || 'Failed to delete album.');
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-[#5F6368] dark:text-[#9AA0A6]">
        Loading album...
      </div>
    );
  }

  if (error || !album) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigate('/albums')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#4268C5] dark:text-[#B3C5FF] hover:underline cursor-pointer"
        >
          <MaterialSymbolsIcon name="arrow_back" size={18} />
          <span>Back to Albums</span>
        </button>
        <div className="rounded-2xl border border-[#F5C2C0] dark:border-[#7A2E33] bg-[#FDECEC] dark:bg-[#5C1414]/40 p-6 text-center space-y-3">
          <p className="text-sm text-[#8C1D1A] dark:text-[#FFDAD6]">
            {error || 'Album not found.'}
          </p>
          <button
            type="button"
            onClick={() => loadAlbum()}
            className="rounded-xl bg-[#4268C5] text-white text-xs font-semibold px-4 py-2 cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => navigate('/albums')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#E2E2EA] cursor-pointer"
          >
            <MaterialSymbolsIcon name="arrow_back" size={16} />
            <span>Back to Albums</span>
          </button>
          <h1 className="text-2xl font-semibold tracking-tight text-[#202124] dark:text-[#E2E2EA]">
            {album.name}
          </h1>
          {album.description && (
            <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6]">{album.description}</p>
          )}
          <p className="text-xs text-[#747684] dark:text-[#8E919E]">
            {items.length === 1 ? '1 item' : `${items.length} items`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openEditModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#1E1F26] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] text-[#202124] dark:text-[#E2E2EA] text-sm font-medium px-3.5 py-2 cursor-pointer"
          >
            <MaterialSymbolsIcon name="edit" size={16} />
            <span>Edit</span>
          </button>
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5C2C0] dark:border-[#7A2E33] bg-[#FDECEC] dark:bg-[#5C1414]/40 hover:bg-[#FADBD8] dark:hover:bg-[#5C1414]/70 text-[#8C1D1A] dark:text-[#FFDAD6] text-sm font-medium px-3.5 py-2 cursor-pointer"
          >
            <MaterialSymbolsIcon name="delete" size={16} />
            <span>Delete</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 rounded-xl bg-[#4268C5] hover:bg-[#3557AD] dark:bg-[#5277D8] text-white text-sm font-semibold px-4 py-2.5 cursor-pointer whitespace-nowrap"
          >
            <MaterialSymbolsIcon name="add_photo_alternate" size={18} />
            <span>Add Media</span>
          </button>
        </div>
      </div>

      {items.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
          {items.map((item) => (
            <div key={item.id} className="relative group">
              <MediaThumbnail
                item={item}
                onOpen={(clicked) => setSelectedMediaId(clicked?.id || null)}
              />
              <button
                type="button"
                onClick={() => setRemoveTarget(item)}
                aria-label={`Remove ${item.file_name} from album`}
                title="Remove from album"
                className="absolute top-2 right-2 h-7 w-7 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition duration-120 cursor-pointer"
              >
                <MaterialSymbolsIcon name="close" size={16} />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon="photo_album"
          title="This album is empty"
          description="Add photos or videos from your library without duplicating files."
          actionLabel="Add Media"
          onAction={openAddModal}
        />
      )}

      {addOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add Media to Album"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#1E1F26] shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-5 py-4 border-b border-[#E8EAED] dark:border-[#2F313A] flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#202124] dark:text-[#E2E2EA]">
                Add Media to {album.name}
              </h2>
              <button
                type="button"
                onClick={() => !adding && setAddOpen(false)}
                aria-label="Close add media dialog"
                className="p-1.5 rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] cursor-pointer"
              >
                <MaterialSymbolsIcon name="close" size={20} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              {addFeedback && (
                <div className="rounded-xl border border-[#F5C2C0] dark:border-[#7A2E33] bg-[#FDECEC] dark:bg-[#5C1414]/40 px-3.5 py-2.5 text-xs text-[#8C1D1A] dark:text-[#FFDAD6]">
                  {addFeedback}
                </div>
              )}

              {loadingLibrary ? (
                <div className="py-12 text-center text-sm text-[#5F6368] dark:text-[#9AA0A6]">
                  Loading your library...
                </div>
              ) : libraryItems.length === 0 ? (
                <div className="py-12 text-center text-sm text-[#5F6368] dark:text-[#9AA0A6]">
                  All your active photos and videos are already in this album.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#5F6368] dark:text-[#9AA0A6]">
                      {selectedToAdd.size} selected
                    </span>
                    <button
                      type="button"
                      onClick={handleSelectAll}
                      className="font-medium text-[#4268C5] dark:text-[#B3C5FF] hover:underline cursor-pointer"
                    >
                      {selectedToAdd.size === libraryItems.length ? 'Deselect All' : 'Select All'}
                    </button>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
                    {libraryItems.map((m) => (
                      <MediaThumbnail
                        key={m.id}
                        item={m}
                        selected={selectedToAdd.has(m.id)}
                        onSelect={() => toggleSelect(m.id)}
                        onOpen={() => toggleSelect(m.id)}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>

            <div className="px-5 py-4 border-t border-[#E8EAED] dark:border-[#2F313A] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                disabled={adding}
                className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] px-4 py-2 text-sm font-medium text-[#202124] dark:text-[#E2E2EA] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmAdd}
                disabled={adding || selectedToAdd.size === 0}
                className="rounded-xl bg-[#4268C5] hover:bg-[#3557AD] text-white text-sm font-semibold px-4 py-2 disabled:opacity-50 cursor-pointer"
              >
                {adding ? 'Adding...' : `Add (${selectedToAdd.size})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {editOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Album"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md rounded-2xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#1E1F26] shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#202124] dark:text-[#E2E2EA]">
                Edit Album
              </h2>
              <button
                type="button"
                onClick={() => !savingEdit && setEditOpen(false)}
                aria-label="Close edit album dialog"
                className="p-1.5 rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] cursor-pointer"
              >
                <MaterialSymbolsIcon name="close" size={20} />
              </button>
            </div>

            {editError && (
              <div className="rounded-xl border border-[#F5C2C0] dark:border-[#7A2E33] bg-[#FDECEC] dark:bg-[#5C1414]/40 px-3.5 py-2.5 text-xs text-[#8C1D1A] dark:text-[#FFDAD6]">
                {editError}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="edit-album-name-input"
                className="block text-xs font-medium text-[#202124] dark:text-[#E2E2EA]"
              >
                Album name
              </label>
              <input
                id="edit-album-name-input"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                maxLength={MAX_ALBUM_NAME_LENGTH}
                autoFocus
                className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#15161B] px-3.5 py-2 text-sm text-[#202124] dark:text-[#E2E2EA] focus:outline-none focus:ring-2 focus:ring-[#4268C5]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-album-desc-input"
                className="block text-xs font-medium text-[#202124] dark:text-[#E2E2EA]"
              >
                Description (optional)
              </label>
              <textarea
                id="edit-album-desc-input"
                rows={3}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                maxLength={MAX_ALBUM_DESCRIPTION_LENGTH}
                className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#FAFAFC] dark:bg-[#15161B] px-3.5 py-2 text-sm text-[#202124] dark:text-[#E2E2EA] focus:outline-none focus:ring-2 focus:ring-[#4268C5] resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                disabled={savingEdit}
                className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] px-4 py-2 text-sm font-medium text-[#202124] dark:text-[#E2E2EA] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="rounded-xl bg-[#4268C5] hover:bg-[#3557AD] text-white text-sm font-semibold px-4 py-2 disabled:opacity-50 cursor-pointer"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmationDialog
        open={deleteOpen}
        title="Delete this album?"
        message="Delete this album? The album and its organization will be removed, but all photos and videos will remain safely in your library."
        confirmLabel="Delete Album"
        variant="danger"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !deleting && setDeleteOpen(false)}
      />

      <ConfirmationDialog
        open={Boolean(removeTarget)}
        title="Remove from album?"
        message="This item will only be removed from this album. It will remain in your Photos library."
        confirmLabel="Remove"
        variant="primary"
        loading={removing}
        onConfirm={handleConfirmRemove}
        onCancel={() => !removing && setRemoveTarget(null)}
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
        onClose={() => setSelectedMediaId(null)}
      />
    </div>
  );
}
