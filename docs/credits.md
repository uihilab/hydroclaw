# Credits

HydroClaw is developed at the Hydroinformatics Lab, Tulane University, by Carlos Erazo Ramirez and Ibrahim Demir. It builds on the following work; the licenses and notices are in [NOTICE](https://github.com/uihilab/hydroclaw/blob/main/NOTICE).

## HydroSuite

HydroClaw builds on **[HydroSuite](https://github.com/uihilab/HydroSuite)** (MIT): the Hydroinformatics Lab's collection of open-source, web-native software, libraries, and datasets for the hydrological and environmental sciences, organized in four pillars: data (datasets, ontologies, and benchmarks), computing (client-side simulation and data exchange), communication (geospatial and 3-D visualization), and community portals (model portals, AI assistants, and education). The HydroSuite repository lists every project in the suite with its repository and reference.

HydroClaw uses these HydroSuite projects directly:

- **[HydroSuite-Analysis](https://github.com/uihilab/HydroSuite-Analysis)**. HydroClaw's AORC retrieval skill (`compute/skills/hydro-fetch-aorc`) is adapted from its retrieval scripts, and the publication figure style of HydroClaw's skills (`compute/skills/_shared/hydro_style.py`) follows the style curated for hydrology in HydroSuite-Analysis.
- **[HydroLang](https://github.com/uihilab/HydroLang)**. A web framework for hydrological data retrieval and analysis, vendored in `hydrolang/` and available to JavaScript skills through the `hydro-run-node` runner. Erazo Ramirez, C., Sermet, Y., Molkenthin, F., and Demir, I. (2022). HydroLang: An open-source web-based programming framework for hydrological sciences. *Environmental Modelling & Software*.

## Interface

- **[Claude Code UI](https://github.com/siteboon/claudecodeui)** (GPL-3.0). HydroClaw's web interface began as a fork of this open-source browser interface for coding agents, by way of Dr. Claw (AGPL-3.0): the chat panel, file browser, terminal, version history, and agent session handling come from it.
- **[figures4papers](https://github.com/ChenLiu-1996/figures4papers)** by Chen Liu (CC BY-NC 4.0), from which the figure style is adapted.
- [React](https://react.dev/), [Vite](https://vitejs.dev/), [Tailwind CSS](https://tailwindcss.com/), [Leaflet](https://leafletjs.com/) with [OpenFreeMap](https://openfreemap.org/) tiles, and [CodeMirror](https://codemirror.net/).

## Methods and data

Every method in the method graph cites its references and the package that implements it; a study's manuscript lists those it used. The datasets are retrieved from their providers (NOAA, USGS, NASA, Copernicus, and others), as recorded with each dataset.
