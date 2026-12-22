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

# Five-city validation. Each city stores batches, orders, nearest km, platform km.
report = json.loads((root / "lade_validation.json").read_bytes())
totals = [sum(col) for col in zip(*report["cities"].values())]
assert all(abs(a-b) < 1e-6 for a, b in zip(totals, report["overall"]))
batches, orders, nearest, platform = totals
print(f"{batches} batches, {orders} orders: {nearest-platform:.1f} km saved ({1-platform/nearest:.2%})")
days = report["dynamic_days"]
n = sum(d["common"] for d in days)
assert len(days) == 30 and sum(d["orders"] for d in days) == 611 and n == 461
assert all(d["adp"] == d["response"] for d in days)
policies = ["append", "adp"]
assert [sum(d[p]["delivered"] for d in days) for p in policies] == [526, 528]
means = [sum(d[p]["arrival_total_min"] for d in days) / n for p in policies]
assert all(abs(a-b) < 1e-6 for a, b in zip(means, report["arrival_minutes"]))
print(f"{n} common new orders: {means[0]-means[1]:.1f} min earlier on average")
speedup = 1 - lade["overall"]["adp"]["mean_ms"] / lade["overall"]["predictive"]["mean_ms"]
print(f"ADP compute time reduction vs online trials: {speedup:.1%}")
