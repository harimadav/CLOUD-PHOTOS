const DEFAULT_MAX_ENTRIES = 100;
const DEFAULT_MAX_BYTES = 50 * 1024 * 1024; // 50 MiB
const DEFAULT_MAX_ENTRY_BYTES = 10 * 1024 * 1024; // 10 MiB
const DEFAULT_TTL_MS = 10 * 60 * 1000; // 10 minutes

export function createThumbnailCache({
  maxEntries = DEFAULT_MAX_ENTRIES,
  maxBytes = DEFAULT_MAX_BYTES,
  maxEntryBytes = DEFAULT_MAX_ENTRY_BYTES,
  ttlMs = DEFAULT_TTL_MS,
  now = () => Date.now(),
} = {}) {
  const entries = new Map();
  const inFlight = new Map();
  let totalBytes = 0;

  function makeKey(userId, mediaId) {
    return `${userId}:${mediaId}`;
  }

  function deleteKey(key) {
    const existing = entries.get(key);
    if (!existing) return;
    totalBytes -= existing.size;
    entries.delete(key);
  }

  function evictIfNeeded(incomingSize) {
    while (entries.size > 0 && (entries.size >= maxEntries || totalBytes + incomingSize > maxBytes)) {
      const oldestKey = entries.keys().next().value;
      deleteKey(oldestKey);
    }
  }

  function get(userId, mediaId) {
    const key = makeKey(userId, mediaId);
    const entry = entries.get(key);
    if (!entry) return null;

    if (now() - entry.createdAt > ttlMs) {
      deleteKey(key);
      return null;
    }

    // Refresh LRU order
    entries.delete(key);
    entries.set(key, entry);
    return entry.value;
  }

  function set(userId, mediaId, value) {
    const size = value?.buffer?.length || 0;
    if (size <= 0 || size > maxEntryBytes || size > maxBytes) {
      return false;
    }

    const key = makeKey(userId, mediaId);
    deleteKey(key);
    evictIfNeeded(size);

    entries.set(key, {
      value,
      size,
      createdAt: now(),
    });
    totalBytes += size;
    return true;
  }

  async function getOrFetch(userId, mediaId, fetcher) {
    const cached = get(userId, mediaId);
    if (cached) {
      return cached;
    }

    const key = makeKey(userId, mediaId);
    if (inFlight.has(key)) {
      return inFlight.get(key);
    }

    const promise = (async () => {
      try {
        const result = await fetcher();
        set(userId, mediaId, result);
        return result;
      } finally {
        inFlight.delete(key);
      }
    })();

    inFlight.set(key, promise);
    return promise;
  }

  function invalidate(userId, mediaId) {
    deleteKey(makeKey(userId, mediaId));
  }

  function clear() {
    entries.clear();
    inFlight.clear();
    totalBytes = 0;
  }

  function stats() {
    return {
      entries: entries.size,
      totalBytes,
      inFlight: inFlight.size,
      maxEntries,
      maxBytes,
      ttlMs,
    };
  }

  return {
    get,
    set,
    getOrFetch,
    invalidate,
    clear,
    stats,
  };
}

export const thumbnailCache = createThumbnailCache();
