import express from 'express';

const router = express.Router();

// GET /api/hydro-intelligence/knowledge-graph
// Used by the Hydro Workspace's Intelligence Panel (HydroProjectWorkspace.tsx).
router.get('/knowledge-graph', async (req, res) => {
    res.json({ nodes: [], edges: [], note: 'Knowledge graph empty — run an analysis to populate.' });
});

export default router;
