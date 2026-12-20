"""Analysis of the planning ablation (Experiment I): metrics, paired statistics, figure.

usage: python analyze.py [results/<run>]   (default results/fixed)
reads  <run>/graphwide*.jsonl (merged), their .eval.jsonl, <run>/cases*.jsonl, cases/*.json, cases_heldout/*.json
writes <run>/summary.json, table_graphwide.csv, table_cases.csv, fig_ablation.png/.pdf
"""
import csv
import json
import random
import sys
from collections import defaultdict
from pathlib import Path
from statistics import median

from scipy.stats import binomtest, wilcoxon

HERE = Path(__file__).resolve().parent
RES = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else HERE / "results" / "fixed"
CONFIGS = ["P0", "P1", "P2", "P3", "P4", "P5", "P7"]
LABELS = {"P0": "P0 full", "P1": "P1 no role", "P2": "P2 no time", "P3": "P3 no space", "P4": "P4 no variables", "P5": "P5 no coverage", "P7": "P7 kind only"}
CATS = ["semantic", "temporal", "spatial", "variable", "structural"]


def rows(path):
    paths = sorted(RES.glob(path)) if isinstance(path, str) else [path]
    for p in paths:
        with open(p, encoding="utf-8") as f:
            for line in f:
                r = json.loads(line)
                if "meta" not in r:
                    yield r


def holm(pvals):
    order = sorted(range(len(pvals)), key=lambda i: pvals[i])
    adj, running = [0.0] * len(pvals), 0.0
    for rank, i in enumerate(order):
        running = max(running, min(1.0, (len(pvals) - rank) * pvals[i]))
        adj[i] = running
    return adj


def bootstrap_diff(a, b, n=5000, seed=1):
    """95% CI of mean(b) - mean(a) over paired goals."""
    rng = random.Random(seed)
    k = len(a)
    ds = []
    for _ in range(n):
        idx = [rng.randrange(k) for _ in range(k)]
        ds.append(sum(b[i] - a[i] for i in idx) / k)
    ds.sort()
    return ds[int(0.025 * n)], ds[int(0.975 * n)]


def signature(rec):
    st = [s for s in rec["steps"] if not s.get("diagnostic")]
    return "|".join(sorted(f"{s['capability']}:{s.get('dataset') or ''}" for s in st))


def graphwide():
    ev = defaultdict(dict)
    for r in rows("graphwide_*of*.eval.jsonl"):
        if r.get("rep", 0) == 0:
            ev[r["config"]][r["id"]] = r
    times = defaultdict(lambda: defaultdict(list))
    sigs = defaultdict(dict)
    for r in rows("graphwide_*of?.jsonl"):
        times[r["config"]][r["id"]].append(r["ms"])
        if r.get("rep", 0) == 0:
            sigs[r["config"]][r["id"]] = signature(r) if r["ok"] else None
    goals = sorted(ev["P0"])
    out, comps = {}, []
    for c in CONFIGS:
        if c not in ev:
            continue
        E = ev[c]
        planned = [g for g in goals if E[g].get("planned")]
        valid = [g for g in planned if E[g].get("valid")]
        ms = [median(times[c][g]) for g in goals]
        out[c] = {
            "goals": len(goals), "planned": len(planned), "valid": len(valid),
            "plannedPct": 100 * len(planned) / len(goals), "validPct": 100 * len(valid) / len(goals),
            "invalidAmongPlanned": len(planned) - len(valid),
            "violatingPlans": {k: sum(1 for g in planned if E[g]["counts"].get(k, 0) > 0) for k in CATS},
            "violations": {k: sum(E[g]["counts"].get(k, 0) for g in planned) for k in CATS},
            "plansWithGaps": sum(1 for g in planned if E[g].get("gaps")),
            "validRelyingOnTrustedAttributes": sum(1 for g in valid if E[g].get("trustedAttributes")),
            "validWithDerivedIntoUntyped": sum(1 for g in valid if E[g].get("derivedIntoUntyped")),
            "stepsMedian": median([E[g]["nSteps"] for g in planned]) if planned else None,
            "expansionsMedian": median([E[g]["expansions"] for g in goals]),
            "expansionsMean": sum(E[g]["expansions"] for g in goals) / len(goals),
            "capped": sum(1 for g in goals if E[g].get("capped")),
            "msMedian": median(ms), "msP90": sorted(ms)[int(0.9 * len(ms))],
            "changedVsP0": sum(1 for g in goals if sigs[c].get(g) != sigs["P0"].get(g)),
        }
    P0 = ev["P0"]
    v0 = [1 if P0[g].get("valid") else 0 for g in goals]
    for c in CONFIGS[1:]:
        if c not in ev:
            continue
        vk = [1 if ev[c][g].get("valid") else 0 for g in goals]
        b = sum(1 for x, y in zip(v0, vk) if x == 1 and y == 0)
        cc = sum(1 for x, y in zip(v0, vk) if x == 0 and y == 1)
        p = binomtest(b, b + cc, 0.5).pvalue if b + cc else 1.0
        lo, hi = bootstrap_diff(v0, vk)
        e0 = [P0[g]["expansions"] for g in goals]
        ek = [ev[c][g]["expansions"] for g in goals]
        try:
            pw = wilcoxon(e0, ek).pvalue if any(x != y for x, y in zip(e0, ek)) else 1.0
        except ValueError:
            pw = 1.0
        comps.append({"config": c, "validLost": b, "validGained": cc, "dValidPct": 100 * (sum(vk) - sum(v0)) / len(goals),
                      "dValidCI95": [100 * lo, 100 * hi], "mcnemarP": p, "expansionsWilcoxonP": pw})
    for comp, adj in zip(comps, holm([x["mcnemarP"] for x in comps])):
        comp["mcnemarPHolm"] = adj
    # P0 plans the evaluator rejects: listed for manual review.
    p0_rejected = [{"id": g, "violations": P0[g]["violations"]} for g in goals if P0[g].get("planned") and not P0[g].get("valid")]
    return out, comps, p0_rejected, ev


def cases(name="cases"):
    defs = {}
    for d in ("cases", "cases_heldout"):
        for f in sorted((HERE / d).glob("*.json")):
            for c in json.loads(f.read_text(encoding="utf-8"))["cases"]:
                defs[c["id"]] = c
    ev = {(r["config"], r["case"]): r for r in rows(RES / f"{name}.eval.jsonl")}
    raw = {(r["config"], r["case"]): r for r in rows(RES / f"{name}.jsonl")}
    table, per = [], defaultdict(lambda: defaultdict(int))
    for (c, cid), e in sorted(ev.items()):
        d, r = defs[cid], raw[(c, cid)]
        used = set(e.get("datasets") or [])
        forbidden = sorted(used & set(d.get("forbid") or []))
        if d.get("allow") is not None:
            forbidden += sorted(x for x in used if not x.startswith("data/") and x not in set(d["allow"]))
        goal_cap = d["goal"]["capability"]
        for s in r["steps"]:
            if s["capability"] == goal_cap:
                for port, bad in (d.get("forbidPorts") or {}).items():
                    v = (s.get("params") or {}).get(port)
                    if v in bad:
                        forbidden.append(f"{port}<-{v}")
        planned = bool(e.get("planned"))
        # In a no-path case no valid plan exists by construction: any plan is an invalid acceptance.
        bad = planned and (bool(forbidden) or not e.get("valid") or d["variant"] == "nopath")
        warned = planned and bool(r.get("usedUncovered"))
        if not planned:
            outcome = "refused"
        elif bad and warned:
            outcome = "accepted_with_warning"
        elif bad:
            outcome = "invalid_accepted"
        else:
            outcome = "valid_plan"
        correct = (d["expect"] == "alternative" and outcome == "valid_plan") or (d["expect"] == "refuse" and outcome in ("refused", "accepted_with_warning"))
        table.append({"config": c, "case": cid, "category": d["category"], "variant": d["variant"], "expect": d["expect"], "probe": bool(d.get("probe")),
                      "outcome": outcome, "correct": correct, "forbiddenUsed": ";".join(forbidden), "violations": " | ".join(e.get("violations") or [])})
        k = per[c]
        k["n"] += 1
        k["correct"] += correct
        k["invalid_accepted"] += outcome == "invalid_accepted"
        k["warned"] += outcome == "accepted_with_warning"
        if d["variant"] == "alt":
            k["alt"] += 1
            k["alt_recovered"] += outcome == "valid_plan"
        else:
            k["nopath"] += 1
            k["nopath_refused"] += outcome in ("refused", "accepted_with_warning")
    summary = {c: {**v, "invalidAcceptancePct": 100 * v["invalid_accepted"] / v["n"],
                   "altRecoveryPct": 100 * v["alt_recovered"] / max(1, v["alt"]),
                   "nopathRefusalPct": 100 * v["nopath_refused"] / max(1, v["nopath"])} for c, v in per.items()}
    return summary, table


def figure(gw, cs, ev, hs=None):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.rcParams.update({"font.size": 9, "font.family": "DejaVu Sans", "axes.spines.top": False, "axes.spines.right": False})
    BLUE, LBLUE, RED, GREEN, ORANGE, PURPLE, GRAY = "#0F4D92", "#9DC3E6", "#B64342", "#3A9A5B", "#E07B39", "#7A5BA6", "#7F7F7F"
    NAMES = {"P0": "P0\nfull", "P1": "P1\n\u2212role", "P2": "P2\n\u2212time", "P3": "P3\n\u2212space", "P4": "P4\n\u2212vars", "P5": "P5\n\u2212cover", "P7": "P7\nkind only"}
    cfg = [c for c in CONFIGS if c in gw]
    x = list(range(len(cfg)))
    names = [NAMES[c] for c in cfg]
    fig, ax = plt.subplots(2, 2, figsize=(10, 7.6))
    a = ax[0][0]
    a.bar([i - 0.2 for i in x], [gw[c]["plannedPct"] for c in cfg], 0.4, label="Plan returned", color=LBLUE)
    a.bar([i + 0.2 for i in x], [gw[c]["validPct"] for c in cfg], 0.4, label="Valid plan (independent check)", color=BLUE)
    for i, c in enumerate(cfg):
        a.text(i + 0.2, gw[c]["validPct"] + 1.5, f"{gw[c]['validPct']:.0f}", ha="center", fontsize=7.5)
    a.set_xticks(x, names)
    a.set_ylabel("Capability goals (%)")
    a.set_ylim(0, 118)
    a.legend(loc="upper center", ncol=2, frameon=False, fontsize=8)
    a.set_title("(a) Planning success and valid planning success", fontsize=9.5, loc="left")
    a = ax[0][1]
    bottom = [0] * len(cfg)
    colors = {"semantic": ORANGE, "temporal": GREEN, "spatial": PURPLE, "variable": RED, "structural": GRAY}
    for k in CATS:
        vals = [gw[c]["violatingPlans"][k] for c in cfg]
        if not any(vals):
            continue
        a.bar(x, vals, 0.6, bottom=bottom, label=k.capitalize(), color=colors[k])
        bottom = [b + v for b, v in zip(bottom, vals)]
    a.set_xticks(x, names)
    a.set_ylabel("Plans with a violation\n(a plan may count in several categories)")
    a.legend(frameon=False, fontsize=8, loc="upper left")
    a.set_title("(b) Compatibility violations by category", fontsize=9.5, loc="left")
    a = ax[1][0]
    pooled = {}
    for c in CONFIGS:
        if c not in cs:
            continue
        p = {k: cs[c][k] + ((hs or {}).get(c, {}).get(k, 0)) for k in ("n", "invalid_accepted", "alt", "alt_recovered", "nopath", "nopath_refused")}
        pooled[c] = p
    cc = list(pooled)
    xx = list(range(len(cc)))
    w = 0.27
    a.bar([i - w for i in xx], [100 * pooled[c]["invalid_accepted"] / pooled[c]["n"] for c in cc], w, label="Invalid workflow accepted", color=RED)
    a.bar(xx, [100 * pooled[c]["alt_recovered"] / pooled[c]["alt"] for c in cc], w, label="Valid alternative recovered", color=GREEN)
    a.bar([i + w for i in xx], [100 * pooled[c]["nopath_refused"] / pooled[c]["nopath"] for c in cc], w, label="Infeasible request refused", color=BLUE)
    a.set_xticks(xx, [NAMES[c] for c in cc])
    a.set_ylabel(f"Controlled cases (%, n = {pooled[cc[0]]['n']})")
    a.set_ylim(0, 118)
    a.legend(frameon=False, fontsize=8, loc="upper center", ncol=2)
    a.set_title("(c) Controlled incompatibility cases", fontsize=9.5, loc="left")
    a = ax[1][1]
    data = [[max(1, ev[c][g]["expansions"]) for g in ev[c]] for c in cfg]
    a.boxplot(data, positions=x, widths=0.5, showfliers=False, medianprops={"color": BLUE}, boxprops={"color": GRAY}, whiskerprops={"color": GRAY}, capprops={"color": GRAY})
    a.set_xticks(x, names)
    a.set_yscale("log")
    a.set_ylabel("Subgoal expansions per goal")
    a2 = a.twinx()
    a2.spines["right"].set_visible(True)
    a2.plot(x, [gw[c]["msMedian"] / 1000 for c in cfg], "o-", color=ORANGE, ms=4, lw=1.2)
    a2.set_ylabel("Median planning time (s)", color=ORANGE)
    a2.set_ylim(0, max(gw[c]["msMedian"] for c in cfg) / 1000 * 1.3)
    a.set_title("(d) Search complexity and planning time", fontsize=9.5, loc="left")
    fig.tight_layout()
    for ext in ("png", "pdf"):
        fig.savefig(RES / f"fig_ablation.{ext}", dpi=300)


def sweep():
    """Objective-weight sensitivity (S2; 'unit' is P6, readiness weighting removed)."""
    d = RES / "sweep"
    if not d.exists():
        return {}
    runs = defaultdict(dict)
    for f in sorted(d.glob("*_?of?.jsonl")):
        name = f.name.rsplit("_", 1)[0]
        for r in rows(f):
            runs[name][r["id"]] = r
    ev = defaultdict(dict)
    for f in sorted(d.glob("*_?of?.eval.jsonl")):
        name = f.name.rsplit("_", 1)[0]
        for r in rows(f):
            ev[name][r["id"]] = r
    base = runs.get("base", {})
    out = {}
    for name, R in runs.items():
        ch = [g for g in base if (signature(base[g]) if base[g]["ok"] else None) != (signature(R[g]) if R.get(g, {}).get("ok") else None)]
        cls = defaultdict(int)
        for r in R.values():
            for k in r.get("classes") or []:
                cls[k] += 1
        E = ev.get(name, {})
        out[name] = {"planned": sum(1 for r in R.values() if r["ok"]), "valid": sum(1 for r in E.values() if r.get("valid")),
                     "changedVsBase": len(ch), "changed": ch[:40], "stepClasses": dict(cls),
                     "stepsTotal": sum(r["nSteps"] for r in R.values() if r["ok"]),
                     "gaps": sum(1 for r in E.values() if r.get("gaps"))}
    return out


def main():
    gw, comps, p0_rejected, ev = graphwide()
    cs, table = cases() if (RES / "cases.eval.jsonl").exists() else ({}, [])
    hs, htable = cases("cases_heldout") if (RES / "cases_heldout.eval.jsonl").exists() else ({}, [])
    table += htable
    sw = sweep()
    with open(RES / "table_graphwide.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["config", "label", "planned", "valid", "validPct", "semantic", "temporal", "spatial", "variable", "structural", "gaps", "stepsMedian", "expansionsMedian", "capped", "msMedian", "changedVsP0", "dValidPct", "CI95", "McNemarP_Holm"])
        cmap = {x["config"]: x for x in comps}
        for c, v in gw.items():
            k = cmap.get(c, {})
            w.writerow([c, LABELS[c], v["planned"], v["valid"], round(v["validPct"], 1), *[v["violatingPlans"][x] for x in CATS], v["plansWithGaps"], v["stepsMedian"], v["expansionsMedian"], v["capped"], round(v["msMedian"]), v["changedVsP0"],
                        round(k.get("dValidPct", 0), 1), "" if not k else f"[{k['dValidCI95'][0]:.1f}, {k['dValidCI95'][1]:.1f}]", "" if not k else f"{k['mcnemarPHolm']:.2g}"])
    if table:
        with open(RES / "table_cases.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(table[0]))
            w.writeheader()
            w.writerows(table)
    json.dump({"graphwide": gw, "comparisons": comps, "p0RejectedByEvaluator": p0_rejected, "cases": cs, "casesHeldout": hs, "sweep": sw}, open(RES / "summary.json", "w"), indent=1)
    figure(gw, cs, ev, hs)
    for c, v in gw.items():
        print(f"{c}: planned {v['planned']}/{v['goals']}, valid {v['valid']} ({v['validPct']:.1f}%), changed vs P0 {v['changedVsP0']}, expansions median {v['expansionsMedian']}, time median {v['msMedian']:.0f} ms; valid plans relying on trusted attribute tables {v['validRelyingOnTrustedAttributes']}, with derived values into untyped inputs {v['validWithDerivedIntoUntyped']}")
    for c, v in cs.items():
        print(f"cases {c}: correct {v['correct']}/{v['n']}, invalid accepted {v['invalid_accepted']}, alt recovered {v['alt_recovered']}/{v['alt']}, no-path refused {v['nopath_refused']}/{v['nopath']}")
    for c, v in hs.items():
        print(f"held-out {c}: correct {v['correct']}/{v['n']}, invalid accepted {v['invalid_accepted']}, alt recovered {v['alt_recovered']}/{v['alt']}, no-path refused {v['nopath_refused']}/{v['nopath']}")
    print(f"P0 plans rejected by the evaluator: {len(p0_rejected)}")
    for name, v in sorted(sw.items()):
        print(f"sweep {name}: planned {v['planned']}, valid {v['valid']}, changed vs base {v['changedVsBase']}, steps {v['stepsTotal']}, plans with gaps {v['gaps']}, classes {v['stepClasses']}")


if __name__ == "__main__":
    main()
