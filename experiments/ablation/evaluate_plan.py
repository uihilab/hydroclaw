"""Independent plan evaluator for the planning ablation (Experiment I).

Written separately from the planner: it reads only the method-graph JSON files
(compute/graph) and a plan's steps, re-derives the data type every step delivers
from its actual inputs, and checks every required input against its full declared
signature. It does not import or port server/utils/graph.js; the rules below are
the type semantics stated in the manuscript (Method Graph, Planning) and in
compute/graph/types.json:

  signature   kind<time,space>[variables]:role; '*' any, '$x' a type variable bound
              consistently over a capability's ports, '{p}' a parameter, '!x' anything but x
  role        an output without a role delivers observed values; an input without a role
              takes values of any role except masks and model output (simulated,
              prediction), which reach it only through a step that passes them on
  time        literal resolutions must agree; a step that sets its output resolution from
              a parameter aggregates and never disaggregates; the parameter must be one of
              its accepted values; a parameter left unset runs with its declared default;
              a value without a time axis (static) cannot be aggregated to a time step;
              a block statistic (block maxima or minima) summarizes several values per
              block, so its input must be finer than the block
  variables   every variable a port names must be delivered (an attribute table of unnamed
              columns is taken on trust for an attributes input); a variable placeholder must
              bind at least one variable; the goal's variables must reach the goal step
  gaps        a capability none of whose methods has an implementation

usage: python evaluate_plan.py <results.jsonl> [more.jsonl ...] [--cases cases_dir] [--graph compute_graph_dir]
writes <results>.eval.jsonl next to each input.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GRAPH = ROOT / "compute" / "graph"
SIG = re.compile(r"^(\$?\w+|\*)<\s*([^,>]+?)\s*,\s*([^>]+?)\s*>\[([^\]]*)\](?::(\$?\w+|\{\w+\}|\*))?$")
TIME_ORDER = ["instant", "subdaily", "hourly", "daily", "monthly", "seasonal", "annual"]
MODELLED = {"simulated", "prediction", "tide"}
# Derived values that an input without a role accepts under the stated semantics; counted as notes, not violations.
DERIVED = {"anomaly", "standardized", "index", "detrended", "deseasonalized", "climatology", "block_max", "block_min", "pot", "quantiles", "trend", "return_levels", "distribution", "metrics", "correlation", "events", "eofs", "pcs"}
BLOCK_STATS = {"block_max", "block_min"}
RAW = {None, "observed"}
REF = re.compile(r"^\{steps\.([\w-]+)\.([\w-]+)\}$")
CATEGORIES = ["structural", "semantic", "temporal", "spatial", "variable", "coverage"]


def load_graph():
    types = json.loads((GRAPH / "types.json").read_text(encoding="utf-8"))
    g = {"aliases": types.get("aliases", {}), "caps": {}, "datasets": {}, "methods": {}}
    files = [GRAPH / "glue.json"] + sorted((GRAPH / "domains").glob("*.json"))
    user = Path.home() / ".hydroclaw" / "graph"
    if user.exists():
        if (user / "glue.json").exists():
            files.append(user / "glue.json")
        files += sorted((user / "domains").glob("*.json"))
    for f in files:
        d = json.loads(f.read_text(encoding="utf-8"))
        for k, bag in (("capabilities", "caps"), ("datasets", "datasets"), ("methods", "methods")):
            for i, v in (d.get(k) or {}).items():
                g[bag].setdefault(i, v)
    g["implemented"] = set()
    for m in g["methods"].values():
        if m.get("implementations"):
            g["implemented"].add(m.get("capability"))
    return g


def parse(sig, aliases):
    if isinstance(sig, dict):
        sig = sig.get("type")
    if not isinstance(sig, str):
        return None
    m = SIG.match(aliases.get(sig, sig).strip())
    if not m:
        return None
    return {"kind": m[1], "time": m[2], "space": m[3], "vars": [v.strip() for v in m[4].split(",") if v.strip()], "role": m[5]}


def is_open(x):
    return x is None or x == "*" or x.startswith("$") or (x.startswith("{") and x.endswith("}"))


def optional(spec):
    return isinstance(spec, dict) and bool(spec.get("optional"))


class Evaluator:
    def __init__(self, graph, registered=None):
        self.g = graph
        self.registered = registered or {}  # path -> signature

    def evaluate(self, rec):
        steps = {s["id"]: s for s in rec["steps"] if not s.get("diagnostic")}
        self.steps, self.memo, self.viol, self.notes = steps, {}, [], []
        if not rec["ok"]:
            return {"planned": False}
        for sid in steps:
            self.delivered(sid, None)
        refs = json.dumps([o["params"] for o in steps.values()])
        roots = [s for s in steps if "{steps.%s." % s not in refs]
        self.check_goal(rec, roots)
        gaps = sorted({s["capability"] for s in steps.values() if not s.get("dataset") and s["capability"] in self.g["caps"] and s["capability"] not in self.g["implemented"]})
        counts = {c: sum(1 for v in self.viol if v[0] == c) for c in CATEGORIES}
        return {"planned": True, "valid": not self.viol, "counts": counts, "gaps": gaps, "violations": [f"{c}: {m}" for c, m in self.viol[:12]],
                "trustedAttributes": sum(1 for n in self.notes if "on trust" in n), "derivedIntoUntyped": sum(1 for n in self.notes if "derived values" in n), "notes": self.notes[:8]}

    def flag(self, cat, msg):
        self.viol.append((cat, msg))

    # ── the type a step (or a reference) delivers ──
    def delivered(self, sid, port):
        key = (sid, port)
        if key in self.memo:
            return self.memo[key]
        self.memo[key] = None  # cycle guard
        s = self.steps.get(sid)
        if s is None:
            self.flag("structural", f"reference to missing step {sid}")
            return None
        if s.get("dataset"):
            ds = self.g["datasets"].get(s["dataset"]) or {}
            prod = ds.get("produces") or {}
            p = s.get("port") or (next(iter(prod)) if len(prod) == 1 else None)
            t = parse(prod.get(p), self.g["aliases"]) if p else None
            if t is None:
                self.flag("structural", f"{sid}: dataset {s['dataset']} port {p} has no type")
            self.memo[key] = t
            return t
        cap = self.g["caps"].get(s["capability"])
        if cap is None:
            self.flag("structural", f"{sid}: unknown capability {s['capability']}")
            return None
        b = self.check_inputs(s, cap)
        outs = cap.get("out") or {}
        port = port if port in outs else next(iter(outs), None)
        t = parse(outs.get(port), self.g["aliases"]) if port else None
        if t is None:
            return None
        t = self.substitute(t, b, s)
        # An output without a role that carries an input's variables passes that input's role on.
        if t["role"] is None:
            for v in parse(outs[port], self.g["aliases"])["vars"]:
                if v.startswith("$") and v in b["from"]:
                    r = b["from"][v]
                    if r not in RAW:
                        t["role"] = r
                        break
        self.memo[key] = t
        return t

    def input_type(self, value):
        if isinstance(value, list):
            value = value[0] if value else None
        if not isinstance(value, str):
            return None, False
        m = REF.match(value)
        if m:
            return self.delivered(m[1], m[2] if m[2] != "output_file" else None), True
        if value in self.registered:
            return parse(self.registered[value], self.g["aliases"]), True
        return None, False

    # ── unification of one capability step with what its inputs deliver ──
    def check_inputs(self, s, cap):
        A = self.g["aliases"]
        # A parameter the plan leaves unset runs with its declared default.
        defaults = {k: v["default"] for k, v in (cap.get("params") or {}).items() if isinstance(v, dict) and "default" in v}
        b = {"vars": {}, "params": {**defaults, **{k: v for k, v in (s.get("params") or {}).items() if not (isinstance(v, str) and v.startswith("{") and not v.startswith("{steps."))}}, "from": {}}
        sid = s["id"]
        out0 = parse(next(iter((cap.get("out") or {}).values()), None), A)
        tparam = out0["time"][1:-1] if out0 and out0["time"].startswith("{") else None
        target = b["params"].get(tparam) if tparam else None
        block_stat = bool(out0 and out0["role"] in BLOCK_STATS)
        if block_stat and not tparam and out0["time"] in TIME_ORDER:
            target = out0["time"]
        if tparam and isinstance(target, str) and not target.startswith("{"):
            allowed = ((cap.get("params") or {}).get(tparam) or {}).get("enum")
            if allowed and target not in allowed:
                self.flag("temporal", f"{sid}: {tparam}={target} not accepted by {s['capability']}")
        passes = set()
        for o in (cap.get("out") or {}).values():
            t = parse(o, A)
            if t:
                passes |= {v for v in t["vars"] if v.startswith("$")}
        for port, spec in (cap.get("in") or {}).items():
            p = parse(spec, A)
            if p is None:
                continue
            d, given = self.input_type(s["params"].get(port))
            if not given:
                if not optional(spec):
                    self.flag("structural", f"{sid}.{port}: required input not supplied")
                continue
            if d is None:
                continue
            self.unify(sid, port, p, d, b, cap, target, passes, block_stat)
        return b

    def bind(self, b, name, value):
        if name not in b["vars"]:
            b["vars"][name] = value
            return True
        return b["vars"][name] == value or is_open(value)

    def part(self, cat, sid, port, what, want, have, b):
        if want is None or want == "*" or have == "*" or is_open(have) and not have.startswith("$"):
            return
        if want.startswith("{"):
            b["params"].setdefault(want[1:-1], have)
            return
        if want.startswith("!"):
            if have == want[1:]:
                self.flag(cat, f"{sid}.{port}: {what} {have} excluded ({want})")
            return
        if want.startswith("$"):
            if not self.bind(b, want, have):
                self.flag(cat, f"{sid}.{port}: {what} {have} disagrees with {want}={b['vars'][want]} from another input")
            return
        if have.startswith("$"):
            return
        if want != have:
            self.flag(cat, f"{sid}.{port}: {what} {have} where {want} is required")

    def unify(self, sid, port, p, d, b, cap, target, passes, block_stat=False):
        self.part("structural", sid, port, "kind", p["kind"], d["kind"], b)
        self.part("temporal", sid, port, "time step", p["time"], d["time"], b)
        self.part("spatial", sid, port, "spatial support", p["space"], d["space"], b)
        # aggregation never disaggregates; a block statistic needs several values per block
        if target and isinstance(target, str) and is_open(p["time"]) and d["time"] == "static" and target in TIME_ORDER:
            self.flag("temporal", f"{sid}.{port}: a static (time-less) input aggregated to {target}")
        if target and isinstance(target, str) and is_open(p["time"]) and d["time"] in TIME_ORDER and target in TIME_ORDER:
            have, want = TIME_ORDER.index(d["time"]), TIME_ORDER.index(target)
            if have > want:
                self.flag("temporal", f"{sid}.{port}: {d['time']} input disaggregated to {target}")
            elif block_stat and have == want:
                self.flag("temporal", f"{sid}.{port}: {target} block statistic of a {d['time']} series (one value per block)")
        # roles
        role = d["role"]
        if p["role"] is not None and p["role"] != "*":
            if p["role"].startswith("$"):
                self.bind(b, p["role"], role or "observed")
            elif p["role"].startswith("{"):
                pass
            elif not (p["role"] == (role or "observed")):
                self.flag("semantic", f"{sid}.{port}: role {role or 'observed'} where {p['role']} is required")
        else:
            if role == "mask":
                self.flag("semantic", f"{sid}.{port}: a mask supplied where values are required")
            elif role in MODELLED and not any(v in passes for v in p["vars"] if v.startswith("$")):
                self.flag("semantic", f"{sid}.{port}: model output ({role}) supplied where observations are required")
            elif role in DERIVED:
                self.notes.append(f"{sid}.{port}: derived values ({role}) accepted by an input that declares no role")
        # variables
        literal = [v for v in p["vars"] if not v.startswith("$")]
        tvars = [v for v in p["vars"] if v.startswith("$")]
        if p["vars"] and not d["vars"] and not (p["role"] == "attributes" and role == "attributes"):
            self.flag("variable", f"{sid}.{port}: input carries no variable where {p['vars']} are required")
            return
        if p["role"] == "attributes" and role == "attributes" and not d["vars"]:
            if p["vars"]:
                self.notes.append(f"{sid}.{port}: {p['vars']} taken on trust from an attribute table of unnamed columns")
            return  # an attribute table of unnamed columns is taken on trust for an attributes input
        missing = [v for v in literal if v not in d["vars"]]
        if missing:
            self.flag("variable", f"{sid}.{port}: {missing} required, {d['vars']} supplied")
        rest = sorted(v for v in d["vars"] if v not in literal)
        for tv in tvars[:1]:
            prev = b["vars"].get(tv)
            # Extra columns are harmless; the inputs disagree only when neither carries the other's variables.
            if isinstance(prev, list) and prev and rest and not (set(prev) <= set(rest) or set(rest) <= set(prev)):
                self.flag("variable", f"{sid}.{port}: {tv} is {prev} on another input, {rest} here")
            if not rest and not literal:
                self.flag("variable", f"{sid}.{port}: variable placeholder {tv} bound to nothing")
            b["vars"].setdefault(tv, rest)
            b["from"][tv] = role

    def substitute(self, t, b, s):
        def one(x):
            if x is None:
                return None
            if x.startswith("$"):
                v = b["vars"].get(x)
                return v if isinstance(v, str) else "*"
            if x.startswith("{"):
                v = b["params"].get(x[1:-1])
                return v if isinstance(v, str) and not v.startswith("{") else "*"
            return x
        vs = []
        for v in t["vars"]:
            if v.startswith("$"):
                bound = b["vars"].get(v)
                vs += bound if isinstance(bound, list) else []
            else:
                vs.append(v)
        role = one(t["role"])
        return {"kind": one(t["kind"]), "time": one(t["time"]), "space": one(t["space"]), "vars": vs, "role": None if role == "*" else role}

    def check_goal(self, rec, roots):
        want = [v for v in rec.get("variables") or []]
        if not want:
            return
        cap = self.g["caps"].get(rec["id"]) or self.g["caps"].get((rec.get("goal") or {}).get("capability", ""))
        goal_steps = [self.steps[r] for r in roots if self.steps[r]["capability"] == (rec.get("capability") or rec["id"])] or [self.steps[r] for r in roots]
        for s in goal_steps:
            c = self.g["caps"].get(s["capability"]) or {}
            ins = [(p, parse(sp, self.g["aliases"])) for p, sp in (c.get("in") or {}).items() if not optional(sp)]
            if not any(t and any(v.startswith("$") for v in t["vars"]) for _, t in ins):
                continue
            got = set()
            for p, _ in ins:
                d, _ = self.input_type(s["params"].get(p))
                if d:
                    got |= set(d["vars"])
            missing = [v for v in want if v not in got]
            if missing:
                self.flag("variable", f"goal {s['id']}: requested {missing} never reach it (inputs carry {sorted(got)})")


def main():
    global GRAPH
    args = sys.argv[1:]
    cases_dir = None
    if "--graph" in args:
        i = args.index("--graph")
        GRAPH = Path(args[i + 1])
        args = args[:i] + args[i + 2:]
    if "--cases" in args:
        i = args.index("--cases")
        cases_dir = Path(args[i + 1])
        args = args[:i] + args[i + 2:]
    g = load_graph()
    case_reg, case_meta = {}, {}
    if cases_dir:
        for f in sorted(cases_dir.glob("*.json")):
            for c in json.loads(f.read_text(encoding="utf-8"))["cases"]:
                case_meta[c["id"]] = c
                case_reg[c["id"]] = {r["path"]: next(iter(r["produces"].values())) for r in c.get("registered", [])}
    for f in args:
        src = Path(f)
        out = src.with_suffix(".eval.jsonl")
        n = 0
        with src.open(encoding="utf-8") as fi, out.open("w", encoding="utf-8") as fo:
            for line in fi:
                rec = json.loads(line)
                if "meta" in rec:
                    fo.write(json.dumps({"meta": rec["meta"], "evaluator": "evaluate_plan.py"}) + "\n")
                    continue
                cid = rec.get("case")
                ev = Evaluator(g, case_reg.get(cid, {})).evaluate({**rec, "capability": (case_meta.get(cid, {}).get("goal") or {}).get("capability")})
                row = {k: rec[k] for k in ("config", "id", "rep", "ok", "ms", "nSteps", "nChecks", "expansions", "capped", "usedUncovered") if k in rec}
                row.update(ev)
                if cid:
                    row["case"] = cid
                    row["datasets"] = sorted({s["dataset"] for s in rec["steps"] if s.get("dataset")} | {v for s in rec["steps"] for v in (s["params"] or {}).values() if isinstance(v, str) and v in case_reg.get(cid, {})})
                fo.write(json.dumps(row) + "\n")
                n += 1
        print(f"{src.name}: {n} plans evaluated -> {out.name}")


if __name__ == "__main__":
    main()
