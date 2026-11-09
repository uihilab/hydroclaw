# Example: 2-D flood inundation of Beaverdam Creek, Virginia, 16 May 2014

This study simulates how far and how deep the flood of 16 May 2014 spread over the Beaverdam Creek valley near Mountville, Virginia. The inflow is the 15-minute discharge record at USGS gage 01643880 (Beaverdam Creek at Route 734 near Mountville), 06:00 to 22:00 UTC, with a peak of 160 m³/s (5,650 ft³/s) at 13:00 UTC. The terrain is the USGS 3DEP DEM over longitude −77.77 to −77.63 and latitude 39.00 to 39.08.

The simulation uses HydroClaw's `hydro-flood-simulation` skill. That skill runs FluxCell, a finite-volume solver of the 2-D shallow-water equations (MUSCL-Hancock reconstruction, HLLC Riemann solver, Manning friction), on the GPU through WebGPU. FluxCell is vendored in `fluxcell/`.

## The instance

| Folder | Agent and model | Question |
|---|---|---|
| [codex-gpt-6.1-sol](codex-gpt-6.1-sol) | Codex, GPT-6.1 Sol, medium effort | q1: extent and depth of the 16 May 2014 flood |

The agent received one request (in [records/codex-2026-11-09.md](records/codex-2026-11-09.md)). It named the gage, the area, the period and the data, but not the method or the skill. The agent found the inundation capability in HydroClaw's method graph and planned these steps:
- fetch the 15-minute record and the DEM;
- check the inflow record and plot the hydrograph;
- run the base simulation (Manning n = 0.035) and two roughness cases (n = 0.025 and 0.050);
- map the maximum depth of the three runs.

## Results

| Run | Manning n | Peak flooded area (km²) | Maximum depth (m) | Outflow (% of inflow) | GPU time (s) | Steps | Relative mass error |
|---|---:|---:|---:|---:|---:|---:|---:|
| Low roughness | 0.025 | 1.56 | 4.32 | 67 | 131 | 107,406 | −1.9 × 10⁻⁸ |
| Base | 0.035 | 1.61 | 4.34 | 62 | 132 | 108,104 | −9.7 × 10⁻⁹ |
| High roughness | 0.050 | 1.66 | 4.45 | 54 | 133 | 109,239 | −5.6 × 10⁻⁹ |

- **Grid:** 396 × 284 cells of 30 m in UTM zone 18N (EPSG:26918). The agent requested the DEM at 30 m, and the solver used it at that resolution.
- **Domain trimming:** the DEM covers a geographic box. Projected to UTM, its valid cells form a slanted quadrilateral inside a 526 × 457 grid, and the solver treats cells without terrain as walls. The skill therefore trims the grid to a rectangle of valid terrain (127,918 edge cells removed, none without data left inside), so water leaves through the open boundary.
- **Volume:** the inflow delivered 3.55 million m³. By 22:00 UTC, 54% to 67% of it had left the domain through the eastern edge, and the rest was still in the valley.
- **Two areas:** the peak flooded area is the largest area under more than 5 cm of water at one time. The extent in the agent's figure table (0.63 to 0.69 mi², 1.63 to 1.80 km²) is the area wet at any time during the event.
- **Roughness:** from n = 0.025 to 0.050, the peak area grows by 7% and arrives 45 minutes later (15:45 to 16:30 UTC), the maximum depth grows by 0.14 m, and the outflow falls from 67% to 54% of the inflow. Roughness changes the timing more than the extent.
- **Limits of the terrain:** the DEM is bare earth. It has no channel bathymetry below the water surface, no culverts and no buildings, so depths in the channel include water that the real channel held below the lidar surface. The results were not compared with observed extents or high-water marks.

### First run, before the trimming

The agent's first run used the untrimmed 526 × 457 grid. Water ponded against the edge of the DEM's footprint, the maximum depth reached 7.1 m, and none of the inflow left the domain. After the skill was corrected, the plan was run again from the study page, with no agent turn. The run records of both runs are in `.hydroclaw/runs/`. The three simulations ran concurrently, and the plan completed in 3 min 23 s.

## What each folder holds

The layout is the same as in the [Gulf compound-flooding example](../gulf-compound-flooding):
- **`Analysis/q1/`:** one folder per step. Each simulation folder holds the maximum-depth and arrival-time GeoTIFFs, a time series of flooded area and volume with the mass balance, a map, and an animation of the flood.
- **`.hydroclaw/`:** the plan (`questions/q1/plan.json`), the scripts the agent wrote, the run record of every step, the token use (`usage.jsonl`) and the agent's recorded decisions.
- **`Data/*/dataset.json`:** the request and the version retrieved for each dataset. The downloaded files are not included; they are retrieved again when the plan runs.

Local paths in these files were replaced: `.` is the study folder, `<hydroclaw>` the HydroClaw checkout, and `~` the home folder.

## Running it

In HydroClaw, add the instance folder with **Existing Workspace** on the Studies page, then run q1 from the study page. The simulation needs a WebGPU adapter. HydroClaw reaches it through a headless Edge or Chrome started by Playwright, and falls back to FluxCell's CPU reference solver when no adapter is available. On the CPU the same runs take about 75 times longer.
