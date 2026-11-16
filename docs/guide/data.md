# Data

A study gets its data in two ways: plan steps that fetch from catalog datasets, and files you already have, registered in place. Either way, the data is recorded, so every number traces back to its source.

## Catalog datasets

Datasets are source nodes of the [method graph](method-graph.md). Each one states:

- what it produces, as typed data (for example `series<daily,point>[discharge]` for USGS daily mean discharge);
- its scope keys: what the study must set before it can be fetched;
- its coverage in space and time, and its resolution;
- its access: protocol, service URL, and authentication (`none` for open data);
- the `fetch` capability that downloads it, and its licence.

## The Data sources page

Inside a study, open **Data sources**.

- The top line shows what is **In this study** (registered datasets) and the **Sign-ins** HydroClaw detected, with counts of datasets and open datasets.
- Filter by domain (**All**, **Hydrology**, **Snow and ice**, **Flash floods**, **Urban**, **Hydroclimate**, **Ocean and coastal**, **Water quality**, **Geospatial**), tick **Open data only**, or type in **Search datasets or variables**.
- Each row shows the dataset, provider, coverage, resolution, and access: **Open**, **Signed in (…)**, or **Needs …**.
- Select a row for what it **Produces**, what it **Needs from the scope**, its licence and service URL, and the methods it feeds.
- **Ask the agent to fetch it** puts a request in the agent's message box: fetch the dataset for the study's scope with HydroClaw's tools, register it, and report coverage and gaps. Choose a model and send. The button is disabled for a dataset whose credential is missing.

You do not need to fetch data by hand before analysis. A plan adds the fetch steps it needs and runs them with the rest of the plan.

## Scope keys

A dataset's scope keys connect it to the study scope. The planner fills them from the scope you confirmed on the Study page:

| Scope key | Filled from |
|---|---|
| `site`, `station`, `basin` | The USGS site number (gage scope) |
| `lat`, `lon`, `point` | The point, the gage's coordinates, or the centre of the region |
| `bbox`, `region` | The region's north, south, west, and east |
| `start`, `end` | The period; optional, so without them the fetcher takes the whole record |
| `period` | The period |

A key that the scope lacks shows in the plan as "Needs from the scope: scope.site" (or the key in question), and the plan stays unready until you set it. For a gage, HydroClaw looks up the name, coordinates, drainage area, hydrologic unit (`huc`), and state from the USGS monitoring-location record when you save the scope. `sites` is the study gage, or a list of gages the agent sets with `set_scope`; `stations` holds weather-station ids (for station climate records) and is set the same way; `huc` can also come from a domain with a `huc`.

## Fetchers

Fetch steps run compute skills in `compute/skills/` (for example `hydro-fetch-usgs`, `hydro-fetch-aorc`, and `hydro-open-meteo-fetch`) or package functions named in the graph. By default fetched files go to `Data/raw/` in the study. A fetcher that supports a coverage check reports availability while the plan is built, before anything downloads.

The agent procedures `hydro-fetch-usgs`, `hydro-fetch-noaa`, `hydro-fetch-nldas`, `hydro-fetch-aorc`, `hydro-fetch-era5`, and `hydro-fetch-chirps` tell the agent how to choose and check these sources (see [Agents](agents.md)).

## Registering your own files

Data you already have is registered, not copied. Ask the agent, for example: "Register my gridded precipitation in D:/data/prism as dataset prism_daily, NetCDF, variable ppt in mm." The agent calls `hydro register_dataset` with:

| Argument | Meaning |
|---|---|
| `id` | Letters, digits, `_`, `.`, or `-`, up to 64 characters |
| `path` | Absolute path to a file or folder |
| `format` | `netcdf`, `zarr`, `parquet`, `csv`, or `geotiff`; detected when left out |
| `pattern` | File pattern inside a folder |
| `variables` | Map from canonical variable to the file's variable: `{"precipitation": {"var": "ppt", "units": "mm"}}`, with optional `toUnits`, `scale`, `offset`, `agg` |
| `produces` | What the files hold, as typed data: `{"flow": "series<daily,point>[discharge]"}`. Variables must be the graph's canonical ids. With it, the planner uses the dataset as a source before any catalog dataset. |
| `grid`, `period`, `description` | Optional metadata |
| `scope` | `project` (this study, the default) or `user` (every study on this instance) |

HydroClaw lists the files, records their count, total size, first and last file, and a sample hash, and stores the entry in `.hydroclaw/datasets.json` (or `~/.hydroclaw/datasets.json` for `user`). A study's own entry wins over a user entry with the same id. Registered datasets appear under **Registered datasets** on the Data stage and under **In this study** on Data sources.

A dataset registered with `produces` is a plan source on its own. Without it, the agent names it in the scope: `set_scope` with `datasets: [{"id": "prism", "role": "reference", "registered": "prism_daily"}]`. Roles are `reference`, `evaluated`, `observation`, or `input`.

## Large datasets: reading only what a step needs

Large gridded and model datasets are read by range, not downloaded whole: only the bytes for the study's area, period, and variables are fetched.

- **Zarr** stores on cloud object storage (NWM v3.0 retrospective, AORC forcing, CMIP6 from the Pangeo catalog) are read chunk by chunk.
- **NetCDF4/HDF5** files (NWM operational forecasts) are read by byte range.
- **GRIB2** files (GFS, HRRR) use their `.idx` index so only the needed messages download.
- **Cloud-optimized GeoTIFFs** are read by window.

Before reading, HydroClaw estimates the size of the request and reports it. There is no size cap: a long record for a basin, point or river reach is legitimate. What a read must do is take exactly the data of the study's region or location, period, and variables. A step stops only when its selection is not narrowed in space (no bounding box, point, basin polygon, or feature ids), so the read would take the whole domain; the message says what to give. Long periods are read in time blocks aligned to the stored chunks (a month by default; a step's `block` sets day, week, month, or year), and each block is written to the output before the next is read, so memory use stays the same however long the period is. Progress is reported per block, and the run record notes the estimate and the bytes read. A step's `max_gb` is advisory only: a larger estimate is noted, and the read goes on.

[SciWrid-Toolkit](https://github.com/uihilab/SciWrid-Toolkit), a WebAssembly reader for GRIB2, NetCDF, Zarr, and GeoTIFF, is a second implementation of the generic grid subset (`fetch.grid.subset`), which the planner uses when the Python packages are not available.

## Keeping or removing downloaded data

Downloads can take many gigabytes. Each study's **Data** stage shows how much its downloaded data take on this computer, per dataset and in total, and the first time a study holds more than 1 GB it asks what to do with them:

- **Keep downloaded data** (the default): the files stay in the study.
- **Remove the files after each run**: when a run finishes, the files of the datasets it used are deleted.

**Remove downloaded files now** deletes them at once, after confirming the size. In every case each dataset's `dataset.json` stays, with its request and the checksums of what was retrieved, so a plan that needs the data fetches them again. Deleting a study offers to delete its downloaded data too.

## Credentials

HydroClaw never asks for, reads, or stores data credentials. It only checks whether they exist, and Settings → **Environment** → **Data access** shows the result:

| Service | What HydroClaw looks for |
|---|---|
| Copernicus CDS (ERA5) | `~/.cdsapirc` |
| NASA Earthdata (NLDAS, GPM, SMAP) | A `~/.netrc` (or `_netrc`) entry for `urs.earthdata.nasa.gov` |
| NOAA Climate Data Online | `NOAA_CDO_TOKEN` in the environment or `.env` |

Create these files yourself, following each provider's instructions, then select **Check again**. Datasets that need Copernicus Marine access or a request form are listed as needing access; HydroClaw does not detect those credentials.
