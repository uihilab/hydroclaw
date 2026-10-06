export const DB_NAME = 'HydroClawCache';
export const STORE_NAME = 'RasterLayers';
const DB_VERSION = 1;

// This store holds multi-hundred-MB raster blobs (GFS/CHIRPS) — ask the
// browser not to evict them under storage pressure the way it would a
// throwaway cache. Best-effort: some browsers auto-grant this for
// already-installed/bookmarked origins and ignore it otherwise; either way
// it's a one-line ask, never a reason to fail if it's unsupported/denied.
let _persistRequested = false;
function requestPersistentStorage() {
  if (_persistRequested) return;
  _persistRequested = true;
  try {
    navigator.storage?.persist?.().then(granted => {
      if (!granted) console.warn('[indexedDB] Persistent storage was not granted — large raster caches may be evicted under disk pressure.');
    }).catch(() => {});
  } catch {}
}

export const initDB = (): Promise<IDBDatabase> => {
  requestPersistentStorage();
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);

    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = (event: any) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
  });
};

export const saveToCache = async (id: string, data: any, metadata: any = {}) => {
  const db = await initDB();
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.put({ 
      id, 
      data, 
      metadata, 
      timestamp: Date.now() 
    });

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
};

export const loadFromCache = async (id: string): Promise<{ data: any; metadata: any } | null> => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(id);

    request.onsuccess = () => {
      if (request.result) {
        resolve({ data: request.result.data, metadata: request.result.metadata });
      } else {
        resolve(null);
      }
    };
    request.onerror = () => reject(request.error);
  });
};

export const clearOldCache = async (maxAgeMs: number = 3 * 24 * 60 * 60 * 1000) => {
  const db = await initDB();
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.openCursor();
    const now = Date.now();

    request.onsuccess = (event: any) => {
      const cursor = event.target.result;
      if (cursor) {
        if (now - cursor.value.timestamp > maxAgeMs) {
          cursor.delete();
        }
        cursor.continue();
      } else {
        resolve();
      }
    };
    request.onerror = () => reject(request.error);
  });
};
