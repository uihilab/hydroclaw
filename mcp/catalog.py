from __future__ import annotations
"""
catalog.py — Dataset Registry
==============================
Loads all YAML files from mcp/datasets/, validates them against the schema,
and exposes a unified Catalog object used by all MCP tools.

Adding a new dataset = drop a YAML in mcp/datasets/ and restart the server.
"""

import os, glob, yaml
from dataclasses import dataclass, field
from typing import Any

_DATASETS_DIR = os.path.join(os.path.dirname(__file__), 'datasets')

REQUIRED_KEYS = ['id', 'name', 'location', 'file_pattern', 'date_regex',
                 'date_format', 'file_format', 'variables']


@dataclass
class VariableSpec:
    raw_name: str
    standard_name: str
    long_name: str
    units_raw: str
    units_out: str
    conversion: str
    description: str = ''


@dataclass
class DatasetEntry:
    id: str
    name: str
    description: str
    source: str
    location: str
    file_pattern: str
    date_regex: str
    date_format: str
    file_format: str           # netcdf | zarr | csv | parquet
    temporal_resolution: str
    wind_height_m: float
    et0_capable: bool
    temporal_coverage: dict    # {start, end}
    spatial: dict              # {lat_min, lat_max, lon_min, lon_max}
    variables: dict[str, VariableSpec]
    derived: dict[str, dict]   # derived variable specs
    resolution_km: float = 0.0

    def available_variables(self) -> list[str]:
        return list(self.variables.keys()) + list(self.derived.keys())

    def file_count(self) -> int:
        """Count files matching pattern in the dataset location."""
        if not os.path.exists(self.location):
            return -1
        return len(glob.glob(os.path.join(self.location, self.file_pattern)))

    def to_summary(self) -> dict:
        return {
            'id'                : self.id,
            'name'              : self.name,
            'source'            : self.source,
            'resolution_km'     : self.resolution_km,
            'temporal_resolution': self.temporal_resolution,
            'et0_capable'       : self.et0_capable,
            'start'             : self.temporal_coverage.get('start'),
            'end'               : self.temporal_coverage.get('end'),
            'variables'         : list(self.variables.keys()),
            'derived'           : list(self.derived.keys()),
            'file_count'        : self.file_count(),
            'location'          : self.location,
            'available'         : os.path.exists(self.location),
        }


class Catalog:
    """Registry of all known datasets, loaded from YAML files."""

    def __init__(self, datasets_dir: str = _DATASETS_DIR):
        self._entries: dict[str, DatasetEntry] = {}
        self._load_all(datasets_dir)

    def _load_all(self, directory: str):
        yamls = glob.glob(os.path.join(directory, '*.yaml'))
        for fp in sorted(yamls):
            try:
                self._load_one(fp)
            except Exception as e:
                print(f'[catalog] WARNING: failed to load {fp}: {e}')

    def _load_one(self, fp: str):
        with open(fp, 'r') as fh:
            raw = yaml.safe_load(fh)

        # Validate required keys
        missing = [k for k in REQUIRED_KEYS if k not in raw]
        if missing:
            raise ValueError(f'{fp}: missing required keys: {missing}')

        # Parse variables
        vars_out = {}
        for std_name, vspec in raw.get('variables', {}).items():
            vars_out[std_name] = VariableSpec(
                raw_name     = vspec.get('raw_name', std_name),
                standard_name= vspec.get('standard_name', std_name),
                long_name    = vspec.get('long_name', std_name),
                units_raw    = vspec.get('units_raw', '?'),
                units_out    = vspec.get('units_out', '?'),
                conversion   = vspec.get('conversion'),
                description  = vspec.get('description', ''),
            )

        entry = DatasetEntry(
            id                  = raw['id'],
            name                = raw.get('name', raw['id']),
            description         = raw.get('description', ''),
            source              = raw.get('source', ''),
            location            = raw['location'].replace('/', os.sep),
            file_pattern        = raw['file_pattern'],
            date_regex          = raw['date_regex'],
            date_format         = raw['date_format'],
            file_format         = raw.get('file_format', 'netcdf'),
            temporal_resolution = raw.get('temporal_resolution', 'daily'),
            wind_height_m       = float(raw.get('wind_height_m', 10)),
            et0_capable         = bool(raw.get('et0_capable', False)),
            temporal_coverage   = raw.get('temporal_coverage', {}),
            spatial             = raw.get('spatial', {}),
            variables           = vars_out,
            derived             = raw.get('derived', {}),
            resolution_km       = float(raw.get('resolution_km', 0)),
        )
        self._entries[entry.id] = entry

    # ── Public API ─────────────────────────────────────────────────────────────

    def list(self) -> list[dict]:
        return [e.to_summary() for e in self._entries.values()]

    def get(self, dataset_id: str) -> DatasetEntry:
        if dataset_id not in self._entries:
            raise KeyError(f"Dataset '{dataset_id}' not found. "
                           f"Available: {list(self._entries.keys())}")
        return self._entries[dataset_id]

    def search(self, query: str) -> list[dict]:
        """Simple text search over id, name, description, variables."""
        q = query.lower()
        results = []
        for e in self._entries.values():
            blob = (e.id + e.name + e.description +
                    ' '.join(e.variables.keys())).lower()
            if q in blob:
                results.append(e.to_summary())
        return results

    def validate(self) -> dict[str, str]:
        """Run basic validation on all entries. Returns {id: status}."""
        report = {}
        for dsid, e in self._entries.items():
            issues = []
            if not os.path.exists(e.location):
                issues.append(f"location not found: {e.location}")
            n = e.file_count()
            if n == 0:
                issues.append("no files matching pattern")
            if e.et0_capable:
                et0_req = {'temp','shortwave','longwave','pressure','specific_humidity'}
                missing = et0_req - set(e.variables.keys())
                if missing:
                    issues.append(f"et0_capable=true but missing: {missing}")
            report[dsid] = 'OK' if not issues else '; '.join(issues)
        return report

    def ids(self) -> list[str]:
        return list(self._entries.keys())


# Singleton — import and use `catalog` directly
catalog = Catalog()


# ── CLI validation ─────────────────────────────────────────────────────────────
if __name__ == '__main__':
    import json, sys
    if '--validate' in sys.argv:
        report = catalog.validate()
        for dsid, status in report.items():
            icon = 'OK' if status == 'OK' else 'FAIL'
            print(f'  [{icon}] {dsid}: {status}')
        sys.exit(0 if all(v == 'OK' for v in report.values()) else 1)
    else:
        print(json.dumps(catalog.list(), indent=2, default=str))
