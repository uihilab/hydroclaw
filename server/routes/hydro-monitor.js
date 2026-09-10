/**
 * server/routes/hydro-monitor.js
 * ─────────────────────────────────
 * GET  /stream            SSE push of continuously-polled Hydro Monitor data
 *                          (see server/pollers/). Subscribes to every pollable
 *                          vertical for the life of the connection and
 *                          unsubscribes on disconnect, so background polling
 *                          only runs while someone actually has the dashboard
 *                          open. Accepts an optional ?bbox=lonMin,latMin,lonMax,latMax
 *                          (Region of Interest) — each distinct bbox gets its
 *                          own independently-cached poller (see pollerManager.js).
 * POST /refresh/:vertical  Manual "Refresh" button target — nudges that
 *                          vertical's worker to poll immediately instead of
 *                          waiting for its next tick. Accepts the same ?bbox=.
 */
import express from 'express';
import * as pollerManager from '../pollers/pollerManager.js';

const router = express.Router();

function parseBbox(raw) {
  if (!raw) return null;
  const parts = String(raw).split(',').map(Number);
  if (parts.length !== 4 || parts.some(n => isNaN(n))) return null;
  return parts;
}

router.get('/stream', (req, res) => {
  const bbox = parseBbox(req.query.bbox);
  const myKey = pollerManager.bboxKeyOf(bbox);

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');

  for (const vertical of pollerManager.POLLABLE_VERTICALS) {
    pollerManager.subscribe(vertical, bbox);
    const snapshot = pollerManager.getLastPayload(vertical, bbox);
    if (snapshot) res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
  }

  // Only relay payloads that belong to THIS connection's own region — onUpdate
  // is a global broadcast across every bbox-keyed worker, not just this one's.
  const stopListening = pollerManager.onUpdate((payload) => {
    if (pollerManager.bboxKeyOf(payload.bbox) !== myKey) return;
    try { res.write(`data: ${JSON.stringify(payload)}\n\n`); } catch {}
  });

  const heartbeat = setInterval(() => {
    try { res.write(': heartbeat\n\n'); } catch {}
  }, 30000);

  req.on('close', () => {
    clearInterval(heartbeat);
    stopListening();
    for (const vertical of pollerManager.POLLABLE_VERTICALS) {
      pollerManager.unsubscribe(vertical, bbox);
    }
  });
});

router.post('/refresh/:vertical', (req, res) => {
  const bbox = parseBbox(req.query.bbox);
  pollerManager.refreshNow(req.params.vertical, bbox);
  res.json({ ok: true });
});

export default router;
