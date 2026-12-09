import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ConfirmationDialog } from '../components/ConfirmationDialog';
import { EmptyState } from '../components/EmptyState';
import {
  fetchPeople,
  fetchPeopleScanStatus,
  fetchPersonAvatarBlobUrl,
  startPeopleScan,
  updatePeoplePreferences,
} from '../services/peopleService';

function PersonAvatar({ personId, representativeFaceId, name }) {
  const [src, setSrc] = useState(null);

  useEffect(() => {
    if (!personId || !representativeFaceId) {
      setSrc(null);
      return undefined;
    }
    const controller = new AbortController();
    let objectUrl = null;
    fetchPersonAvatarBlobUrl(personId, controller.signal)
      .then((url) => {
        if (url) {
          objectUrl = url;
          setSrc(url);
        }
      })
      .catch(() => {});
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [personId, representativeFaceId]);

  if (src) {
    return (
      <img
        src={src}
        alt={name || 'Unnamed person'}
        className="w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover border-2 border-[#E8EAED] dark:border-[#2F313A] group-hover:border-[#4268C5] dark:group-hover:border-[#B3C5FF] transition-colors"
      />
    );
  }

  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-[#EEF0FF] dark:bg-[#253B73] text-[#4268C5] dark:text-[#B3C5FF] flex items-center justify-center text-2xl font-semibold border-2 border-[#E8EAED] dark:border-[#2F313A] group-hover:border-[#4268C5] dark:group-hover:border-[#B3C5FF] transition-colors">
      {initial}
    </div>
  );
}

export function PeoplePage() {
  const [scanStatus, setScanStatus] = useState(null);
  const [people, setPeople] = useState([]);
  const [pagination, setPagination] = useState({ hasMore: false, offset: 0, limit: 50 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [statusData, peopleData] = await Promise.all([
        fetchPeopleScanStatus(),
        fetchPeople({ limit: 50, offset: 0 }),
      ]);
      setScanStatus(statusData);
      setPeople(peopleData.items || []);
      setPagination(peopleData.pagination || { hasMore: false, offset: 0, limit: 50 });
    } catch (err) {
      setError(err?.message || 'Failed to load People.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activeJobs = (scanStatus?.counts?.pending || 0) + (scanStatus?.counts?.processing || 0);
  useEffect(() => {
    if (!scanStatus?.peopleEnabled || activeJobs === 0) return undefined;
    const timer = setInterval(() => {
      loadData();
    }, 4000);
    return () => clearInterval(timer);
  }, [scanStatus?.peopleEnabled, activeJobs, loadData]);

  async function handleEnableConsent() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await updatePeoplePreferences(true);
      await startPeopleScan();
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to enable People.');
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdrawConsent() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await updatePeoplePreferences(false);
      setWithdrawOpen(false);
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to withdraw People consent.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStartScan() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await startPeopleScan();
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to start library scan.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadMore() {
    if (!pagination.hasMore || busy) return;
    setBusy(true);
    try {
      const nextOffset = (pagination.offset || 0) + (pagination.limit || 50);
      const data = await fetchPeople({ limit: 50, offset: nextOffset });
      setPeople((prev) => [...prev, ...(data.items || [])]);
      setPagination(data.pagination || { hasMore: false, offset: nextOffset, limit: 50 });
    } catch (err) {
      setError(err?.message || 'Failed to load more people.');
    } finally {
      setBusy(false);
    }
  }

  const counts = scanStatus?.counts || { total: 0, pending: 0, processing: 0, completed: 0, failed: 0 };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#202124] dark:text-[#E2E2EA]">People</h1>
          <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6]">
            Automatically grouped faces from your photo library.
          </p>
        </div>

        {scanStatus?.peopleEnabled && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleStartScan}
              disabled={busy}
              className="rounded-xl bg-[#4268C5] hover:bg-[#3557AD] text-white text-xs font-semibold px-4 py-2 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Scanning...' : 'Scan Library'}
            </button>
            <button
              type="button"
              onClick={() => setWithdrawOpen(true)}
              disabled={busy}
              className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#F1F3F6] dark:hover:bg-[#282A30] text-xs font-medium px-3.5 py-2 cursor-pointer"
            >
              Disable People
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-[#F5C2C0] dark:border-[#7A2E33] bg-[#FDECEC] dark:bg-[#5C1414]/40 px-4 py-3 text-xs text-[#8C1D1A] dark:text-[#FFDAD6]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="flex flex-col items-center gap-2 animate-pulse">
              <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-[#F1F3F6] dark:bg-[#1E1F26]" />
              <div className="h-4 w-20 rounded bg-[#F1F3F6] dark:bg-[#1E1F26]" />
            </div>
          ))}
        </div>
      ) : !scanStatus?.peopleEnabled ? (
        <div className="rounded-2xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#F7F8FA] dark:bg-[#1A1B21] p-8 max-w-2xl mx-auto text-center space-y-4">
          <h2 className="text-lg font-semibold text-[#202124] dark:text-[#E2E2EA]">
            Enable People & Face Grouping
          </h2>
          <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6]">
            CLOUD PHOTOS can detect and group faces in your private photos locally on the server.
            Facial biometric embeddings are never shared with third parties and are deleted if you disable this feature.
          </p>
          <button
            type="button"
            onClick={handleEnableConsent}
            disabled={busy}
            className="rounded-xl bg-[#4268C5] hover:bg-[#3557AD] text-white text-sm font-semibold px-5 py-2.5 disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'Enabling...' : 'Enable People & Scan Photos'}
          </button>
        </div>
      ) : (
        <>
          {counts.total > 0 && (
            <div className="rounded-xl border border-[#E8EAED] dark:border-[#2F313A] bg-[#F7F8FA] dark:bg-[#1A1B21] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
              <span>
                Scan jobs: <strong>{counts.completed}</strong> completed,{' '}
                <strong>{counts.pending}</strong> pending,{' '}
                <strong>{counts.processing}</strong> processing
                {counts.failed > 0 ? `, ${counts.failed} failed` : ''}
                {counts.skipped > 0 ? `, ${counts.skipped} skipped` : ''} (total {counts.total})
              </span>
            </div>
          )}

          {people.length === 0 ? (
            <EmptyState
              title="No people grouped yet"
              description="Click Scan Library to detect faces in your active photos."
            />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6">
              {people.map((person) => (
                <Link
                  key={person.id}
                  to={`/people/${person.id}`}
                  className="group flex flex-col items-center text-center gap-2 focus:outline-none"
                >
                  <PersonAvatar
                    personId={person.id}
                    representativeFaceId={person.representativeFaceId}
                    name={person.name}
                  />
                  <div>
                    <p className="text-sm font-medium text-[#202124] dark:text-[#E2E2EA] truncate max-w-[140px]">
                      {person.name || 'Unnamed person'}
                    </p>
                    <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
                      {person.photoCount} {person.photoCount === 1 ? 'photo' : 'photos'}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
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
        </>
      )}

      <ConfirmationDialog
        open={withdrawOpen}
        title="Disable People & delete face data?"
        message="Disabling People will permanently delete all face detections, embeddings, and person groups for your account. Your original photos will not be affected."
        confirmLabel="Disable & Delete Data"
        variant="danger"
        loading={busy}
        onConfirm={handleWithdrawConsent}
        onCancel={() => !busy && setWithdrawOpen(false)}
      />
    </div>
  );
}
