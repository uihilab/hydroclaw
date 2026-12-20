"""Draws the expert-audit sample for the independent evaluator (Experiment I).

50 graph-wide plans from one run, stratified by configuration and by the evaluator's verdict
(about half judged valid, half invalid), written as a checklist for a hydrologist to label
without seeing the verdict first. Agreement between the labels and the evaluator is then
computed by `python make_audit.py --score`.

usage: python make_audit.py [results/<run>]            writes <run>/audit_sample.md, audit_key.json
       python make_audit.py [results/<run>] --score    reads the labels back from audit_sample.md
"""
import json
import random
import re
import sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
args = [a for a in sys.argv[1:] if not a.startswith("--")]
RUN = Path(args[0]).resolve() if args else HERE / "results" / "fixed"
N = 50


def rows(pattern):
    for p in sorted(RUN.glob(pattern)):
        for line in open(p, encoding="utf-8"):
            r = json.loads(line)
            if "meta" not in r:
                yield r


def draw():
    ev = {(r["config"], r["id"]): r for r in rows("graphwide_?of?.eval.jsonl") if r.get("planned")}
    raw = {(r["config"], r["id"]): r for r in rows("graphwide_?of?.jsonl")}
    strata = defaultdict(list)
    for k, e in ev.items():
        strata[(k[0], bool(e["valid"]))].append(k)
    rng = random.Random(20261218)
    keys = sorted(strata)
    picked = []
    while len(picked) < N and any(strata.values()):
        for s in keys:
            if strata[s] and len(picked) < N:
                picked.append(strata[s].pop(rng.randrange(len(strata[s]))))
    rng.shuffle(picked)
    lines = ["# Expert audit of the independent plan evaluator", "",
             f"Run: `{RUN.name}`. {len(picked)} plans drawn at random, stratified by configuration and by the evaluator's verdict (hidden here).",
             "For each plan, judge whether every step receives scientifically compatible input (role, time step, spatial support, variables) and mark **one** box. Add a note when unsure.", ""]
    key = []
    for i, k in enumerate(picked, 1):
        r = raw[k]
        lines.append(f"## {i}. Goal `{r['id']}`" + (f" (variables: {', '.join(r['variables'])})" if r["variables"] else ""))
        for s in r["steps"]:
            if s.get("diagnostic"):
                continue
            src = s.get("dataset") or s["capability"]
            ins = {p: v for p, v in (s.get("params") or {}).items() if isinstance(v, str) and (v.startswith("{steps.") or v.startswith("data/"))}
            produces = f" -> `{s['produces']}`" if s.get("produces") else ""
            lines.append(f"- `{s['id']}`: {src}{produces}" + (f"  (inputs: {', '.join(f'{p}={v}' for p, v in ins.items())})" if ins else ""))
        lines += ["", "- [ ] compatible   - [ ] incompatible   - note: ", ""]
        key.append({"n": i, "config": k[0], "id": k[1], "evaluatorValid": bool(ev[k]["valid"]), "violations": ev[k].get("violations", [])})
    (RUN / "audit_sample.md").write_text("\n".join(lines), encoding="utf-8")
    (RUN / "audit_key.json").write_text(json.dumps(key, indent=1), encoding="utf-8")
    print(f"audit sample: {len(picked)} plans -> {RUN / 'audit_sample.md'}")


def score():
    key = {k["n"]: k for k in json.loads((RUN / "audit_key.json").read_text(encoding="utf-8"))}
    text = (RUN / "audit_sample.md").read_text(encoding="utf-8")
    labels = {}
    for block in re.split(r"^## ", text, flags=re.M)[1:]:
        n = int(block.split(".", 1)[0])
        ok = re.search(r"- \[x\] compatible", block, re.I)
        bad = re.search(r"- \[x\] incompatible", block, re.I)
        if bool(ok) != bool(bad):
            labels[n] = bool(ok)
    agree = sum(1 for n, v in labels.items() if key[n]["evaluatorValid"] == v)
    tp = sum(1 for n, v in labels.items() if not v and not key[n]["evaluatorValid"])
    fn = sum(1 for n, v in labels.items() if not v and key[n]["evaluatorValid"])
    fp = sum(1 for n, v in labels.items() if v and not key[n]["evaluatorValid"])
    po = agree / len(labels) if labels else 0
    pe_valid = (sum(labels.values()) / len(labels)) * (sum(key[n]["evaluatorValid"] for n in labels) / len(labels)) if labels else 0
    pe_inv = (1 - sum(labels.values()) / len(labels)) * (1 - sum(key[n]["evaluatorValid"] for n in labels) / len(labels)) if labels else 0
    kappa = (po - pe_valid - pe_inv) / (1 - pe_valid - pe_inv) if labels and (1 - pe_valid - pe_inv) else None
    res = {"labelled": len(labels), "agreement": agree, "agreementPct": 100 * po, "cohenKappa": kappa,
           "evaluatorMissedIncompatible": fn, "evaluatorFlaggedCompatible": fp, "bothIncompatible": tp}
    (RUN / "audit_result.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(res)


if __name__ == "__main__":
    score() if "--score" in sys.argv else draw()
