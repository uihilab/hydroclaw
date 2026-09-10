/**
 * server/pollers/pollerManager.js
 * ─────────────────────────────────
 * Owns the lifecycle of the per-vertical poller worker_threads: spawns one on
 * the first subscriber, terminates it once the last subscriber leaves (so
 * HydroClaw only spends background API calls while someone actually has
 * Hydro Monitor open), and keeps the latest payload per vertical so a newly
 * connecting client gets an instant snapshot instead of waiting for the next
 * poll tick. Consumed by server/routes/hydro-monitor.js.
 *
 * Keyed by `${vertical}|${bboxKey}`, not just `vertical` — a client with a
 * Region of Interest set gets its own independently-cached, independently-
 * filtered worker rather than sharing (or corrupting) the default nationwide
 * one. Discovery/caching inside each normalizer stays unscoped by bbox (site
 * rosters don't change), only the emitted point list is filtered per worker.
 */
import { Worker } from 'worker_threads';
import path from 'path';
import { fileURLToPath } from 'url';
import { POLL_INTERVAL_MS, NORMALIZERS } from './normalizers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKER_PATH = path.join(__dirname, 'pollerWorker.js');

/** @type {Map<string, {worker: Worker, refCount: number, lastPayload: any}>} */
const _state = new Map();
const _listeners = new Set();

function serverBaseUrl() {
  return process.env.HYDROCLAW_SERVER_URL || `http://localhost:${process.env.PORT || 3001}`;
}

/** Stable key for a bbox (or 'default' when unset) — used both as the Map key suffix and echoed to clients. */
export function bboxKeyOf(bbox) {
  return Array.isArray(bbox) && bbox.length === 4 ? bbox.map(n => Number(n).toFixed(2)).join(',') : 'default';
}

function stateKey(vertical, bbox) {
  return `${vertical}|${bboxKeyOf(bbox)}`;
}

/** Register a callback invoked with every payload posted by any poller worker. Returns an unsubscribe function. */
export function onUpdate(fn) {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

function notifyListeners(payload) {
  for (const fn of _listeners) {
    try { fn(payload); } catch (err) { console.error('[pollerManager] listener error:', err.message); }
  }
}

/** Verticals this manager knows how to poll (climatological is excluded — see normalizers.js). */
export const POLLABLE_VERTICALS = Object.keys(NORMALIZERS);

export function subscribe(vertical, bbox = null) {
  if (!NORMALIZERS[vertical]) return;
  const key = stateKey(vertical, bbox);
  let entry = _state.get(key);
  if (!entry) {
    const worker = new Worker(WORKER_PATH, {
      workerData: {
        vertical,
        bbox,
        intervalMs: POLL_INTERVAL_MS[vertical] || 30 * 60 * 1000,
        baseUrl: serverBaseUrl(),
        token: process.env.HYDROCLAW_INTERNAL_TOKEN || '',
      },
    });
    entry = { worker, refCount: 0, lastPayload: null };
    worker.on('message', (payload) => {
      entry.lastPayload = payload;
      notifyListeners(payload);
    });
    worker.on('error', (err) => {
      console.error(`[pollerManager] worker for '${key}' crashed:`, err.message);
    });
    _state.set(key, entry);
    console.log(`[pollerManager] started poller for '${key}' (every ${Math.round((POLL_INTERVAL_MS[vertical] || 0) / 60000)} min)`);
  }
  entry.refCount += 1;
}

export function unsubscribe(vertical, bbox = null) {
  const key = stateKey(vertical, bbox);
  const entry = _state.get(key);
  if (!entry) return;
  entry.refCount -= 1;
  if (entry.refCount <= 0) {
    entry.worker.terminate().catch(() => {});
    _state.delete(key);
    console.log(`[pollerManager] stopped poller for '${key}' — no more subscribers`);
  }
}

export function getLastPayload(vertical, bbox = null) {
  return _state.get(stateKey(vertical, bbox))?.lastPayload ?? null;
}

export function refreshNow(vertical, bbox = null) {
  const entry = _state.get(stateKey(vertical, bbox));
  if (entry) entry.worker.postMessage({ type: 'refresh-now' });
}
