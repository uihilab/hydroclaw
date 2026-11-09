# FluxCell (vendored solver)

Vendored from FluxCell 0.9.0 (muscl-hancock-webgpu, commit e0c8b26), MIT licence, unchanged:
`webgpu.mjs` and `shaders/` (the GPU solvers), `model.mjs`, and `reference.mjs` and `muscl-reference.mjs` (the f64 CPU
references, used when no WebGPU adapter is available). Node has no WebGPU, so the skill runs the GPU
kernels in a headless browser through Playwright. Used by `compute/skills/hydro-flood-simulation`. Update by
copying these files from a newer FluxCell release.
