"""
External Drive Configuration
============================
Single source of truth for all paths and study periods when running
the analysis pipeline.

Usage in scripts:
    from ext_config import EXT

Usage in notebooks (at top of cell):
    import sys; sys.path.insert(0, r'c:\\Users\\cerazoramirez\\Documents\\HydroSuiteAnalysis\\notebooks')
    from ext_config import EXT
"""
import os, re, glob
import pandas as pd

# ── Data Root ─────────────────────────────────────────────────────────
# Defaults to the project root directory, but can be overridden by environment variable.
_DEFAULT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
_EXT_ROOT = os.environ.get('HYDRO_DATA_DIR', _DEFAULT_ROOT)

class ExtConfig:
    # ── Data sources ────────────────────────────────────────────────────────────
    AORC_DIR  = os.path.join(_EXT_ROOT, 'aorc', 'processed')        # aorc_YYYYMMDD_south_states.nc
    NLDAS_DIR = os.path.join(_EXT_ROOT, 'data', 'processed', 'nldas_southern')  # YYYYMMDD_southern.nc

    AORC_PATTERN  = 'aorc_*_south_states.nc'
    NLDAS_PATTERN = '*_southern.nc'

    # ── GeoJSON boundaries ──────────────────────────────────────────────────────
    GEO_SOUTH = os.path.join(_EXT_ROOT, '..', '..', 'Documents',
                             'HydroSuiteAnalysis', 'data', 'raw', 'basins', 'Southern_US.geojson')
    GEO_LA    = os.path.join(_EXT_ROOT, '..', '..', 'Documents',
                             'HydroSuiteAnalysis', 'data', 'raw', 'basins', 'Louisiana_State.geojson')

    # ── Results output ──────────────────────────────────────────────────────────
    RESULTS_ROOT = os.path.join(_EXT_ROOT, 'results')

    # ── Study periods ───────────────────────────────────────────────────────────
    DECADE_START = '2000-01-01'
    DECADE_END   = '2010-12-31'
    YEARS        = list(range(2000, 2011))   # 2000 .. 2010

    # ── Variable names in processed files ──────────────────────────────────────
    AORC_PRECIP_VAR  = 'precip'          # mm/day (already aggregated)
    NLDAS_PRECIP_VAR = 'Rainf'           # kg/m²/s — multiply by 86400 for mm/day
    NLDAS_TEMP_VAR   = 'Tair'            # K
    AORC_TEMP_VAR    = 'temp'            # K

    # ── Helpers ─────────────────────────────────────────────────────────────────
    def results_dir(self, period: str) -> str:
        """Return (and create) the results directory for a given period label."""
        if not os.path.exists(_EXT_ROOT):
            raise FileNotFoundError(
                f'External drive not found: {_EXT_ROOT}\n'
                'Please connect the drive (D:\\) and try again.'
            )
        d = os.path.join(self.RESULTS_ROOT, period)
        os.makedirs(os.path.join(d, 'figures'), exist_ok=True)
        os.makedirs(os.path.join(d, 'tables'),  exist_ok=True)
        return d

    def fig_path(self, period: str, name: str) -> str:
        return os.path.join(self.results_dir(period), 'figures', name)

    def tbl_path(self, period: str, name: str) -> str:
        return os.path.join(self.results_dir(period), 'tables', name)

    def _date_from_aorc(self, fp):
        m = re.search(r'aorc_(\d{8})_south_states', os.path.basename(fp))
        return pd.to_datetime(m.group(1), format='%Y%m%d') if m else None

    def _date_from_nldas(self, fp):
        m = re.search(r'(\d{8})_southern', os.path.basename(fp))
        return pd.to_datetime(m.group(1), format='%Y%m%d') if m else None

    def discover_aorc(self, start=None, end=None):
        """Return list of (date, path) tuples for AORC processed files in range."""
        files = sorted(glob.glob(os.path.join(self.AORC_DIR, self.AORC_PATTERN)))
        result = []
        s = pd.to_datetime(start) if start else pd.Timestamp.min
        e = pd.to_datetime(end)   if end   else pd.Timestamp.max
        for fp in files:
            d = self._date_from_aorc(fp)
            if d and s <= d <= e:
                result.append((d, fp))
        return result

    def discover_nldas(self, start=None, end=None):
        """Return list of (date, path) tuples for NLDAS processed files in range."""
        files = sorted(glob.glob(os.path.join(self.NLDAS_DIR, self.NLDAS_PATTERN)))
        result = []
        s = pd.to_datetime(start) if start else pd.Timestamp.min
        e = pd.to_datetime(end)   if end   else pd.Timestamp.max
        for fp in files:
            d = self._date_from_nldas(fp)
            if d and s <= d <= e:
                result.append((d, fp))
        return result

# Singleton — import and use EXT directly
EXT = ExtConfig()
