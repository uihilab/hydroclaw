/**
 * server/pollers/pollerWorker.js
 * ────────────────────────────────
 * One generic worker_thread, parameterized per vertical via workerData.
 * Runs isolated from the main Express event loop — a slow/hanging external
 * API call here (EONET, FIRMS, AWDB, ...) never blocks anything else
 * HydroClaw is serving. Spawned/terminated by pollerManager.js based on
 * whether anyone actually has Hydro Monitor open.
 */
import { parentPort, workerData } from 'worker_threads';
import { NORMALIZERS } from './normalizers.js';

const { vertical, intervalMs, baseUrl, token, bbox } = workerData;
const normalize = NORMALIZERS[vertical];

let timer = null;

async function tick() {
  try {
    const result = await normalize(baseUrl, token, bbox ?? null);
    parentPort.postMessage({ vertical, bbox: bbox ?? null, ...result, fetchedAt: new Date().toISOString() });
  } catch (err) {
    parentPort.postMessage({ vertical, bbox: bbox ?? null, error: err.message, fetchedAt: new Date().toISOString() });
  }
  timer = setTimeout(tick, intervalMs);
}

parentPort.on('message', (msg) => {
  if (msg?.type === 'refresh-now') {
    if (timer) clearTimeout(timer);
    tick();
  }
});

tick();
