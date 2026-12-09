export const MAX_CONCURRENT_THUMBNAIL_FETCHES = 3;

const thumbnailQueue = [];
let activeThumbnailFetches = 0;

/**
 * Enqueue an async thumbnail fetch task with bounded concurrency.
 * @template T
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
export function enqueueThumbnailFetch(task) {
  return new Promise((resolve, reject) => {
    const run = async () => {
      activeThumbnailFetches += 1;
      try {
        resolve(await task());
      } catch (err) {
        reject(err);
      } finally {
        activeThumbnailFetches -= 1;
        if (thumbnailQueue.length > 0) {
          const next = thumbnailQueue.shift();
          next();
        }
      }
    };

    if (activeThumbnailFetches < MAX_CONCURRENT_THUMBNAIL_FETCHES) {
      run();
    } else {
      thumbnailQueue.push(run);
    }
  });
}

/**
 * Deduplicate concurrent async operations by key using an in-flight Map.
 * @template T
 * @param {Map<string, Promise<T>>} inFlightMap
 * @param {string} key
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
export function deduplicateInFlight(inFlightMap, key, task) {
  if (inFlightMap.has(key)) {
    return inFlightMap.get(key);
  }
  const promise = Promise.resolve()
    .then(task)
    .finally(() => {
      inFlightMap.delete(key);
    });
  inFlightMap.set(key, promise);
  return promise;
}
