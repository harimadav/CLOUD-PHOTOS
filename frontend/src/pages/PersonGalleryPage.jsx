import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BulkSelectionToolbar } from '../components/BulkSelectionToolbar';
import { ConfirmationDialog } from '../components/ConfirmationDialog';
import { EmptyState } from '../components/EmptyState';
import { MediaGrid } from '../components/gallery/MediaGrid';
import { MediaPreviewModal } from '../components/gallery/MediaPreviewModal';
import { useBulkSelection } from '../hooks/useBulkSelection';
import {
  deletePerson,
  fetchPeople,
  fetchPersonMedia,
  mergePeople,
  removeFaceFromPerson,
  renamePerson,
  splitPerson,
  updatePersonRepresentative,
} from '../services/peopleService';

export function PersonGalleryPage() {
  const { personId } = useParams();
  const navigate = useNavigate();

  const [person, setPerson] = useState(null);
  const [items, setItems] = useState([]);
  const [allPeople, setAllPeople] = useState([]);
  const [pagination, setPagination] = useState({ hasMore: false, offset: 0, limit: 50, total: 0 });
  const [selectedMediaId, setSelectedMediaId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [renameOpen, setRenameOpen] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitCreateNew, setSplitCreateNew] = useState(true);
  const [splitNewName, setSplitNewName] = useState('');
  const [removeFaceOpen, setRemoveFaceOpen] = useState(false);

  const {
    selectedSet,
    selectedIds,
    selectedCount,
    toggleSelection,
    selectAll,
    clearSelection,
  } = useBulkSelection();

  const loadGallery = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [galleryData, peopleData] = await Promise.all([
        fetchPersonMedia(personId, { limit: 50, offset: 0 }),
        fetchPeople({ limit: 100, offset: 0 }),
      ]);
      setPerson(galleryData.person);
      setNameInput(galleryData.person?.name || '');
      setItems(galleryData.items || []);
      setPagination(galleryData.pagination || { hasMore: false, offset: 0, limit: 50, total: 0 });
      setAllPeople((peopleData.items || []).filter((p) => p.id !== personId));
    } catch (err) {
      setError(err?.message || 'Failed to load person gallery.');
    } finally {
      setLoading(false);
    }
  }, [personId]);

  useEffect(() => {
    loadGallery();
  }, [loadGallery]);

  async function handleRename(e) {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError('');
    try {
      const updated = await renamePerson(personId, trimmed);
      setPerson((prev) => ({ ...prev, name: updated.name }));
      setRenameOpen(false);
    } catch (err) {
      setError(err?.message || 'Failed to rename person.');
    } finally {
      setBusy(false);
    }
  }

  async function handleMerge(e) {
    e.preventDefault();
    if (!mergeTargetId || busy) return;
    setBusy(true);
    setError('');
    try {
      await mergePeople(personId, mergeTargetId);
      setMergeOpen(false);
      navigate(`/people/${mergeTargetId}`, { replace: true });
    } catch (err) {
      setError(err?.message || 'Failed to merge people.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePerson() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await deletePerson(personId);
      navigate('/people', { replace: true });
    } catch (err) {
      setError(err?.message || 'Failed to delete person.');
      setBusy(false);
    }
  }

  function getSelectedFaceIds() {
    const faceIds = [];
    for (const mediaId of selectedIds) {
      const item = items.find((i) => i.id === mediaId);
      if (item?.faceId) faceIds.push(item.faceId);
    }
    return faceIds;
  }

  async function handleSplit(e) {
    e.preventDefault();
    const faceIds = getSelectedFaceIds();
    if (faceIds.length === 0 || busy) return;
    setBusy(true);
    setError('');
    try {
      await splitPerson(personId, {
        faceIds,
        createNewPerson: splitCreateNew,
        newName: splitCreateNew ? splitNewName.trim() || null : null,
      });
      setSplitOpen(false);
      setSplitNewName('');
      clearSelection();
      await loadGallery();
    } catch (err) {
      setError(err?.message || 'Failed to split faces.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveFaces() {
    const faceIds = getSelectedFaceIds();
    if (faceIds.length === 0 || busy) return;
    setBusy(true);
    setError('');
    try {
      for (const faceId of faceIds) {
        await removeFaceFromPerson(personId, faceId);
      }
      setRemoveFaceOpen(false);
      clearSelection();
      await loadGallery();
    } catch (err) {
      setError(err?.message || 'Failed to remove face association.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSetRepresentative() {
    const faceIds = getSelectedFaceIds();
    if (faceIds.length !== 1 || busy) return;
    setBusy(true);
    setError('');
    try {
      const updated = await updatePersonRepresentative(personId, faceIds[0]);
      setPerson((prev) => ({ ...prev, representativeFaceId: updated.representativeFaceId }));
      clearSelection();
    } catch (err) {
      setError(err?.message || 'Failed to update representative photo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadMore() {
    if (!pagination.hasMore || busy) return;
    setBusy(true);
    try {
      const nextOffset = (pagination.offset || 0) + (pagination.limit || 50);
      const data = await fetchPersonMedia(personId, { limit: 50, offset: nextOffset });
      setItems((prev) => [...prev, ...(data.items || [])]);
      setPagination(data.pagination || { hasMore: false, offset: nextOffset, limit: 50 });
    } catch (err) {
      setError(err?.message || 'Failed to load more photos.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/people"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#4268C5] dark:text-[#B3C5FF] hover:underline"
          >
            &larr; Back to People
          </Link>
          <h1 className="text-2xl font-semibold text-[#202124] dark:text-[#E2E2EA]">
            {person?.name || 'Unnamed person'}
          </h1>
          <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
            {pagination.total || items.length} {(pagination.total || items.length) === 1 ? 'photo' : 'photos'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setRenameOpen(true)}
            className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] px-3.5 py-2 text-xs font-medium text-[#202124] dark:text-[#E2E2EA] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] cursor-pointer"
          >
            Rename
          </button>
          {allPeople.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMergeTargetId(allPeople[0]?.id || '');
                setMergeOpen(true);
              }}
              className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] px-3.5 py-2 text-xs font-medium text-[#202124] dark:text-[#E2E2EA] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] cursor-pointer"
            >
              Merge
            </button>
          )}
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="rounded-xl border border-[#F5C2C0] dark:border-[#7A2E33] px-3.5 py-2 text-xs font-medium text-[#C53935] dark:text-[#FFB4AB] hover:bg-[#FDECEC] dark:hover:bg-[#5C1414]/40 cursor-pointer"
          >
            Delete Group
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#F5C2C0] dark:border-[#7A2E33] bg-[#FDECEC] dark:bg-[#5C1414]/40 px-4 py-3 text-xs text-[#8C1D1A] dark:text-[#FFDAD6]">
          {error}
        </div>
      )}

      <BulkSelectionToolbar
        selectedCount={selectedCount}
        totalCount={items.length}
        onSelectAll={() => selectAll(items.map((i) => i.id))}
        onClear={clearSelection}
      >
        {selectedCount === 1 && (
          <button
            type="button"
            onClick={handleSetRepresentative}
            disabled={busy}
            className="rounded-xl bg-[#4268C5] hover:bg-[#3557AD] text-white text-xs font-semibold px-3 py-1.5 disabled:opacity-50 cursor-pointer"
          >
            Set as Representative
          </button>
        )}
        <button
          type="button"
          onClick={() => setSplitOpen(true)}
          disabled={busy}
          className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] px-3 py-1.5 text-xs font-medium text-[#202124] dark:text-[#E2E2EA] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] cursor-pointer"
        >
          Split
        </button>
        <button
          type="button"
          onClick={() => setRemoveFaceOpen(true)}
          disabled={busy}
          className="rounded-xl bg-[#D93025] hover:bg-[#B3261E] text-white text-xs font-semibold px-3 py-1.5 disabled:opacity-50 cursor-pointer"
        >
          Remove Association
        </button>
      </BulkSelectionToolbar>

      {loading ? (
        <div className="py-16 text-center text-sm text-[#5F6368] dark:text-[#9AA0A6]">
          Loading photos...
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="No active photos"
          description="This person currently has no active photos."
        />
      ) : (
        <MediaGrid
          items={items}
          selectedSet={selectedSet}
          onSelect={(item) => toggleSelection(item?.id)}
          onOpen={(item) => setSelectedMediaId(item.id)}
        />
      )}

      {pagination.hasMore && (
        <div className="flex justify-center pt-4">
          <button
            type="button"
            onClick={handleLoadMore}
            disabled={busy}
            className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] px-5 py-2 text-sm font-medium text-[#202124] dark:text-[#E2E2EA] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] cursor-pointer"
          >
            {busy ? 'Loading...' : 'Load more'}
          </button>
        </div>
      )}

      {renameOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleRename}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#1E1F26] border border-[#E8EAED] dark:border-[#2F313A] p-6 space-y-4"
          >
            <h2 className="text-base font-semibold text-[#202124] dark:text-[#E2E2EA]">Rename person</h2>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              maxLength={120}
              placeholder="Enter name"
              className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#121319] px-3 py-2 text-sm text-[#202124] dark:text-[#E2E2EA]"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !nameInput.trim()}
                className="rounded-xl bg-[#4268C5] text-white px-4 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {mergeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleMerge}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#1E1F26] border border-[#E8EAED] dark:border-[#2F313A] p-6 space-y-4"
          >
            <h2 className="text-base font-semibold text-[#202124] dark:text-[#E2E2EA]">Merge into another person</h2>
            <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              All photos from this group will be combined into the selected person.
            </p>
            <select
              value={mergeTargetId}
              onChange={(e) => setMergeTargetId(e.target.value)}
              className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#121319] px-3 py-2 text-sm text-[#202124] dark:text-[#E2E2EA]"
            >
              {allPeople.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name || 'Unnamed person'} ({p.photoCount})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMergeOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !mergeTargetId}
                className="rounded-xl bg-[#4268C5] text-white px-4 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                Merge
              </button>
            </div>
          </form>
        </div>
      )}

      {splitOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleSplit}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#1E1F26] border border-[#E8EAED] dark:border-[#2F313A] p-6 space-y-4"
          >
            <h2 className="text-base font-semibold text-[#202124] dark:text-[#E2E2EA]">
              Split {selectedCount} selected {selectedCount === 1 ? 'face' : 'faces'}
            </h2>
            <label className="flex items-center gap-2 text-xs text-[#202124] dark:text-[#E2E2EA]">
              <input
                type="checkbox"
                checked={splitCreateNew}
                onChange={(e) => setSplitCreateNew(e.target.checked)}
              />
              Create a new person group (uncheck to leave unassigned)
            </label>
            {splitCreateNew && (
              <input
                type="text"
                value={splitNewName}
                onChange={(e) => setSplitNewName(e.target.value)}
                maxLength={120}
                placeholder="Optional new person name"
                className="w-full rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-white dark:bg-[#121319] px-3 py-2 text-sm text-[#202124] dark:text-[#E2E2EA]"
              />
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSplitOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-[#4268C5] text-white px-4 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                Confirm Split
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmationDialog
        open={removeFaceOpen}
        title="Remove face association?"
        message={`Remove ${selectedCount} selected ${selectedCount === 1 ? 'face' : 'faces'} from this person group? Your original photos will not be deleted.`}
        confirmLabel="Remove"
        variant="danger"
        loading={busy}
        onConfirm={handleRemoveFaces}
        onCancel={() => !busy && setRemoveFaceOpen(false)}
      />

      <ConfirmationDialog
        open={deleteOpen}
        title="Delete person group?"
        message="Deleting this person group will not delete your original photos from cloud storage."
        confirmLabel="Delete Group"
        variant="danger"
        loading={busy}
        onConfirm={handleDeletePerson}
        onCancel={() => !busy && setDeleteOpen(false)}
      />

      <MediaPreviewModal
        items={items}
        selectedId={selectedMediaId}
        onClose={() => setSelectedMediaId(null)}
        onSelect={setSelectedMediaId}
      />
    </div>
  );
}
