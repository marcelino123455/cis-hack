from __future__ import annotations

import re

JARGON = re.compile(r"kVArh|factor de potencia|HFP|\bHP\b|cos ?φ|armónic", re.I)


def test_findings_contract(findings, catalog):
    ids = {e["id"] for e in catalog["equipment"]}
    assert 6 <= len(findings) <= 8
    assert [f["rank"] for f in findings] == list(range(1, len(findings) + 1))
    for f in findings:
        s = f["savings"]["annualPEN"]
        assert 0 <= s["low"] <= s["base"] <= s["high"], f["id"]
        assert len(f["title"].split()) <= 8, f["title"]
        assert 1 <= len(re.findall(r"[.!?](?:\s|$)", f["explanation"])) <= 4, f["id"]
        assert f["confidence"] in ("alta", "media", "baja") and f["effort"] in ("bajo", "medio", "alto")
        assert f["category"] in ("horarios", "demanda", "equipos", "tarifa", "iluminacion", "datos")
        assert set(f["equipmentIds"]) <= ids, f["id"]
        assert f["evidence"] and f["actions"] and f["assumptions"] and f["calc"]["formula"]
        assert not JARGON.search(f["headline"] + f["explanation"]), f["id"]
        if f.get("chart"):
            assert f["chart"]["type"] == "hourly-profile"
            assert all(len(s_["values"]) == 24 for s_ in f["chart"]["series"])
            assert {s_["kind"] for s_ in f["chart"]["series"]} >= {"now", "target"}
        if f["savings"]["annualPEN"]["base"] > 0:
            assert f["confidence"] != "baja"          # lo conservador gana: lo dudoso no suma al total


def test_sorted_by_base(findings):
    bases = [f["savings"]["annualPEN"]["base"] for f in findings]
    assert bases == sorted(bases, reverse=True)


def test_price_spike_not_counted(findings):
    f = next(x for x in findings if x["id"] == "energy-price-spike")
    assert f["savings"]["annualPEN"]["base"] == 0 and f["confidence"] == "baja"


def test_summary_savings_is_sum_without_overlap(ds, facts, prices, bills, findings, catalog):
    import summary
    s = summary.build_summary(catalog, facts, prices, bills, findings, False)
    ops = [f for f in findings if f["id"] != "energy-price-spike"]
    assert s["savings"]["annualPEN"]["base"] == sum(f["savings"]["annualPEN"]["base"] for f in ops)
    assert s["savings"]["overlapPEN"] == 0
    assert abs(sum(s["energy"]["sharePct"].values()) - 100) < 0.5
    assert 80 < s["energy"]["coverageVsBillPct"] < 84
    assert s["energy"]["storeOpenHours"] == [10, 22]
    assert s["demand"]["contractUsagePct"] == 98.6
    assert 0 < s["energy"]["closedHoursPct"] < 25
    assert s["money"]["avgMonthlyBillPEN"] < s["money"]["avgMonthlyBillWithIgvPEN"]
    pct = sum(t["pct"] for t in s["topEquipment"])
    assert 95 < pct < 101
