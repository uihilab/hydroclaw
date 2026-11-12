# Methods without a library entry: what is left and how to add them

On 2026-11-09, 111 of the 429 domain methods in `compute/graph/domains/*.json` have a library entry
(`compute/methods/lib/index*.json`). An agent planning a study writes a script only for a method
without one. This note is the context for adding more, by a person or an LLM, at low cost.

## Two ways to add a method

1. **A call spec** (`index.calls.json`) when the method is one package function, possibly
   followed by a few calls on its result. The generic caller for the runtime
   (`call/call.py`, `call/call.R`; `call/call.mjs` for HydroLang) maps the step's inputs onto
   the arguments. The ref syntax is in the header of each caller. Examples: `extRemes::fevd`
   then `return.level` (chained), `SPEI::spi` once per scale (`each`), WhiteboxTools (file in,
   file out), `hydroGOF::KGE` (two inputs paired by date with `$values:a@b`).
2. **A script** (`python/` or `r/`, entry with `file`) when the method needs a package object
   built from several inputs, a calibration loop or a model run. One script can serve a family:
   the entry's `mode` replaces `__MODE__` in the script (see `r/wq.wrtds.R`, nine EGRET methods,
   and `r/rr.gr4j.R`, GR4J with or without CemaNeige).

Key every entry `method@runtime:package` exactly as the graph lists the implementation, and use
the capability's input names (`file`, `flow`, `observed`, `path`, ...), not new ones. Test each
entry through the runner on real data (`scripts/run-library-method.mjs`) and record what it ran
on in `tested`. Never test on generated data. Where a validation case exists
(`~/HydroClaw/experiments/data/coverage/<method>/` with the reference in
`~/HydroClaw/benchmark-references/coverage/<method>/expected.csv`), compare against it.

## Done as scripts on 2026-11-08 (the parts an agent most often gets wrong)

- **WRTDS with EGRET:** loads, Kalman, stationary and generalized flow normalization, runPairs,
  runGroups, flux bias, contour and C-Q figures. EGRET's `eList` needs `populateDaily`
  (Q in m3/s; `qConvert` 35.3147 for cfs), `compressData` + `populateSampleColumns` (censored
  values as intervals) and an INFO frame with `paStart` and `paLong`. Tested on Potomac nitrate.
- **GR4J and GR4J-CemaNeige with airGR:** Michel calibration, warm-up, split-sample evaluation,
  Oudin PET from temperature, and the cfs or m3/s to mm/day conversion from the drainage area.
- **2-D flood simulation:** the `hydro-flood-simulation` skill (FluxCell on the GPU, vendored
  in `fluxcell/`).

## Done on 2026-11-09 (all checked against a reference where one exists)

- **TEOS-10 seawater** (`python/seawater.teos10.py`, gsw, one mode per method): absolute salinity,
  conservative temperature, density, sound speed, spiciness, pressure from depth, N2 per cast,
  dynamic height and steric height per cast. Matches the GSW check values to 1e-12 or better;
  dynamic height differs by up to 0.17% because GSW-Python 3.6 interpolates with PCHIP.
- **Tidal harmonic analysis** (`python/tide.utide.py`): UTide OLS with nodal corrections and
  Monte Carlo intervals; San Francisco 2023 within 7 mm and 1.03 deg of NOAA's constants.
- **Evapotranspiration**: Thornthwaite and Hargreaves as `SPEI` call specs (monthly; the R caller
  now refuses non-monthly input to `$ts` and `$tsdiff`), and `python/et.pyet.py` for FAO-56
  Penman-Monteith (FAO Example 18), Hamon (pyet method 2; the default method 0 is Oudin's form
  with an uncalibrated k and runs about 60% high) and Oudin.
- **Precipitation frequency**: `python/amax.pandas.py` (sliding or fixed-interval annual maxima by
  duration, coverage over the whole year) and `r/idf.lmom.R` (GEV by L-moments per duration,
  bootstrap limits, depths non-decreasing with duration).
- **Product evaluation**: `python/eval.contingency.py` (xskillscore contingency scores per station
  and pooled).
- **ENSO**: `python/enso.oni.py`, CPC's ONI with 30-year bases sliding in 5-year steps; 728 of
  728 seasons 1966-2026 within 0.012 degC of the CPC table.

## What is left, by difficulty for an LLM

**Quick: one call; write a spec.** Packages are installed or install on first use.
- ET (the rest): Priestley-Taylor, Abtew, ASCE standardized and Penman 1948 are new modes of
  `python/et.pyet.py` (`pyet.priestley_taylor`, `pyet.abtew`, `pyet.pm_asce`, `pyet.penman`).
  They need radiation; no local test series has it, so test them when one is fetched.
- Tides (the rest): prediction and datums (`hatyan`), T_TIDE through `oce`. Validation cases
  exist for `prediction.noaa_harmonic` and `datums.noaa_first_reduction`.
- Seawater (the rest): the remaining profile methods reuse `python/seawater.teos10.py`.
- Distributions, testing, verification, timeseries, spectral, uncertainty (about 30, statistics):
  scipy.stats, statsmodels and properscoring calls, like the existing specs.
- Baseflow (9): `baseflow` (Python package) separation functions, one per filter.
- Sea-level trends (part of 15): `statsmodels` OLS on annual means; `$t:file` gives years.

**Medium: several calls; spec with `then` or a short script.**
- Climate extremes (9): the ETCCDI indices in `xclim.indices` take xarray DataArrays with units.
  The Python caller has no DataArray ref yet. Add `$xr:key:col`, a DataArray with a `time`
  coordinate and `attrs['units']` from a column suffix (`_c` to degC, `_mm` to mm/d), and most
  `xclim` indices become one-line specs.
- Regional frequency (5) and precipitation frequency (5): `lmomco`/`lmom` regional
  L-moments; each needs a table of sites, so each is one short R script.
- Rating curves (4): `segmented` / `nls` fits of Q = a (h - h0)^b; a short script.
- Censored water-quality statistics (6): `NADA2::cenros`, `cfit`, `ATS`, `censeaken`. Install
  NADA2 and EnvStats first. Censoring comes from a remark column ("<"), as `wq.wrtds.R` reads it.
- Geostatistics (9): `gstat::variogram` then `fit.variogram` then `krige` need an `sf` points
  table with a CRS and a target grid; `pykrige.ok.OrdinaryKriging(x, y, z, model).execute("grid", gx, gy)`
  is shorter. One script for the family, mode = model or kriging type.

**Hard: models, gridded data, or many inputs; write a tested script for each family.**
- Teleconnection indices and EOFs (15 + 6): `xeofs` on gridded SST or SLP anomalies.
  Area weighting (sqrt cos lat), the base period for anomalies and the sign convention of each
  index (PDO, NAO) are where agents go wrong. Validate against the NOAA PSL index series.
- Climate change and delta methods (11): CMIP6 fetch is in `index.fetch.json`. Bias correction
  (`xclim.sdba` quantile mapping) needs aligned historical and future DataArrays.
- Remote-sensing products and indices (18): STAC loads are in `index.fetch.json`. Indices are
  band arithmetic on the loaded stack; cloud masking per product is the hard part.
- Groundwater models (14): `pastas.Model` with stress models (`pastas.RfuncFunc`,
  `ps.RechargeModel`), then `solve`; recharge and SGI follow from the solved model.
- Water-quality metabolism, sediment, stream temperature (13): `streamMetabolizer` (Bayesian,
  slow), sediment rating curves (a regression with a bias correction), stream temperature
  regressions. Each family is one script.
- `hydrology/data` (16) and other fetch methods: covered by the fetch library where a source
  exists. The rest need credentials or a source agreement.

## HydroLang

`call/call.mjs` calls `hydro.analyze.<module>.<function>` from the vendored HydroLang
(`hydrolang/hydro.js`, loaded by `compute/skills/_shared/hydroclaw.mjs`). It is used only where
HydroLang matches a reference package (`call/HYDROLANG_CHECK.md`). No graph method uses it yet,
because every graph method had a reference package entry first. Fix the functions listed there
as wrong before pointing specs at them.
