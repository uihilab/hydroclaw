# HydroClaw videos and README loops

- `github` (1920x1080, 56 s): the method hypergraph, planning by hypergraph resolution, the run moving node to node through each question of the Gulf compound-flooding example, why the results hold, results, repository.
- `social` (1080x1350, 60 s): the app, uncropped: the studies list, the method hypergraph on the Methods page, the Gulf coastal compound-flooding example (study, plan, results), the agent conversation on the Beaver Dam study (the request, the plan it reports), the FluxCell flood animations, runnable methods, agent procedures, why the results hold.
- `gif` (1200x675, 13 s loop): one study planned and run on the method hypergraph, for the repository README (`docs/images/hypergraph-gulf.gif`, `docs/images/hypergraph-flood.gif`). The frame holds the plan's nodes with the domains they belong to (hydrology, ocean and coastal, geospatial and so on); the status line names the steps resolving or running. Planning resolves from the goal back to data; the run fires each step once all its inputs exist. Steps on the same capability with the same inputs are one node with a count (the gauges' two fetches, the three flood simulations).

Content comes from the repository and the studies; nothing is invented. The flood animation is the one the flood skill wrote (`Analysis/q1/inundation_simulation/flood_animation.gif`); `out/flood/f*.png` are its frames (`ffmpeg -i flood_animation.gif -vsync 0 out/flood/f%03d.png`).

```
node scripts/video/build-data.mjs                          # out/data.json, figures, logo
node scripts/video/render.mjs gif --study gulf --out docs/images/hypergraph-gulf.gif
node scripts/video/render.mjs gif --study flood --out docs/images/hypergraph-flood.gif
node scripts/video/render.mjs github                       # out/hydroclaw-github.mp4

npm run dev                                                # the social video needs the app
node scripts/video/screens.mjs http://localhost:5200/      # out/screens/ (portrait, uncropped)
node scripts/video/flood-rec.mjs http://localhost:5200/ Flood-beaverdam-codex   # out/floodrec/
node scripts/video/readme-shots.mjs http://localhost:5200/ # out/readme/: plan-flood, studies, hypergraph, agent-request/plan/fix (copied to docs/images)
node scripts/video/agent-antigravity.mjs http://localhost:5200/  # out/readme/agent-antigravity-request, -plan (Gulf-antigravity-v3)
node scripts/video/render.mjs social                       # out/hydroclaw-social.mp4

node scripts/video/render.mjs gif --study flood --stills 2.5,7.5   # preview frames in out/stills
```

Rendering uses the installed Microsoft Edge through Playwright, and ffmpeg. `app.mjs` holds what the capture scripts share (opening the app and a study, hiding the study's token-budget line). Timings and captions are in `anim.html`: `T` and `caption(...)` for `github`, `prepareSocial` for `social`, `GT` and `prepareGif` for `gif`.
