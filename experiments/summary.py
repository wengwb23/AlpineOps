"""Recalculate the paired benchmark and read the archived LaDe aggregates."""
import csv
import json
from collections import Counter
from pathlib import Path
from statistics import mean

root = Path(__file__).resolve().parent
with (root / "batch.csv").open(encoding="utf-8-sig", newline="") as src:
    rows = list(csv.DictReader(src))
assert sorted(int(r["seed"]) for r in rows) == list(range(200))
assert sorted(Counter(r["dist"] for r in rows).values()) == [40] * 5
for method in ("append", "response", "adp"):
    assert all(int(r[method + "_new"]) == 8 for r in rows)
    print(method, {metric: round(mean(float(r[method + "_" + metric]) for r in rows), 5)
                   for metric in ("response", "finish", "distance")})
wait = lambda m: mean(float(r[m + "_response"]) for r in rows)
for baseline in ("append", "response"):
    print(baseline, "to adp", f"{1-wait('adp')/wait(baseline):.3%}")
delta = [float(r["adp_response"]) - float(r["response_response"]) for r in rows]
print("faster / equal / slower", sum(d < 0 for d in delta), delta.count(0), sum(d > 0 for d in delta))
lade = json.loads((root / "lade.json").read_bytes())
for m, v in lade["overall"].items():
    print("LaDe", m, v["delivered"], "/", v["orders"], round(v["mean_ms"], 2), "ms")
print("online / ADP", round(lade["overall"]["predictive"]["mean_ms"] /
                            lade["overall"]["adp"]["mean_ms"], 2))
