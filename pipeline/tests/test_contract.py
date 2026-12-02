"""Forma de los JSON frente a shared/types.ts (validación estructural manual, sin dependencias)."""
from __future__ import annotations

from pathlib import Path

import pytest

SAMPLE = Path(__file__).resolve().parent.parent.parent / "data" / "sample"
pytestmark = pytest.mark.skipif(not (SAMPLE / "summary.json").exists(), reason="sin data/sample")

KINDS = {"grid", "switchgear", "transformer", "generator", "board", "transfer", "lighting", "chiller", "pump", "ahu", "ventilation"}
num = (int, float)


def is_num(x):
    return isinstance(x, num) and not isinstance(x, bool)


def test_hourly(sample):
    h = sample["hourly"]
    assert h["startISO"] == "2026-04-01T00:00:00-05:00" and h["hours"] == 4392
    for k, v in h["kw"].items():
        assert len(v) == 4392 and all(x is None or is_num(x) for x in v)
    for v in h.get("kvar", {}).values():
        assert len(v) == 4392


def test_profiles_monthly(sample):
    for p in sample["profiles"].values():
        assert set(p) == {"weekday", "weekend", "p10", "p90"} and all(len(p[k]) == 24 for k in p)
    m = sample["monthly"]
    assert m["months"] == ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]
    for p in m["points"].values():
        assert set(p) == {"kwh", "peakKw", "hpKwh", "hfpKwh"} and all(len(p[k]) == 6 for k in p)
        assert all(abs(a + b - c) <= 2 for a, b, c in zip(p["hpKwh"], p["hfpKwh"], p["kwh"]))


def test_bills(sample):
    for b in sample["bills"]:
        for k in ("month", "file", "contractedKwHP", "contractedKwHFP", "maxDemandHpKw", "maxDemandHfpKw", "coincidentDemandKw", "energyBrgMWh",
                  "energyHpMWh", "energyHfpMWh", "loadFactor", "reactiveExcessKvarh", "reactiveExcessPEN", "totalUSD", "totalPEN", "totalAllInPEN", "lines"):
            assert k in b, k
        assert all(l["currency"] in ("USD", "PEN") and is_num(l["amount"]) for l in b["lines"])
    assert any(b.get("notes") for b in sample["bills"])


def test_findings_shape(sample):
    for f in sample["findings"]:
        for k in ("id", "rank", "title", "headline", "explanation", "category", "equipmentIds", "savings", "effort", "confidence", "evidence", "actions", "assumptions", "calc"):
            assert k in f, (f["id"], k)
        r = f["savings"]["annualPEN"]
        assert set(r) == {"low", "base", "high"} and all(is_num(x) for x in r.values())
        assert all(set(e) == {"label", "value"} for e in f["evidence"])
        assert isinstance(f["calc"]["inputs"], dict)


def test_summary_shape(sample):
    s = sample["summary"]
    assert set(s) >= {"site", "money", "energy", "demand", "savings", "topEquipment", "dataQuality"}
    assert set(s["money"]) >= {"avgMonthlyBillPEN", "annualizedBillPEN", "fxPENperUSD", "avgPricePerKwhPEN", "marginalPricePerKwhPEN", "pricePerKwPeakPENmonth"}
    assert set(s["energy"]) >= {"totalMeasuredKwh", "avgKw", "sharePct", "closedHoursPct", "storeOpenHours", "coverageVsBillPct"}
    assert set(s["demand"]) >= {"contractedKw", "maxHpKw", "maxHfpKw", "contractUsagePct"}
    assert set(s["savings"]) >= {"annualPEN", "findingsCount", "pctOfBill"}
    assert all(set(t) == {"id", "kwh", "pct", "costPEN"} for t in s["topEquipment"])


def test_topology(sample):
    t = sample["topology"]
    cat = {e["id"] for e in sample["catalog"]["equipment"]}
    assert {n["id"] for n in t["nodes"]} == cat
    assert all(n["kind"] in KINDS and "label" in n and n["equipmentId"] in cat for n in t["nodes"])
