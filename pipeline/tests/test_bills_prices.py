from __future__ import annotations

import pytest


def test_six_bills_parse_and_balance(bills):
    assert [b["month"] for b in bills] == ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]
    for b in bills:
        assert abs(b["energyHpMWh"] + b["energyHfpMWh"] - b["energyBrgMWh"]) < 0.01
        assert b["contractedKwHP"] == b["contractedKwHFP"] == 686
        assert abs(b["totalAllInPEN"] - (b["totalPEN"] + b["totalUSD"] * b["fxPENperUSD"])) < 0.02
        assert b["totalAllInExIgvPEN"] < b["totalAllInPEN"]
        assert all(l["currency"] in ("USD", "PEN") for l in b["lines"])


def test_totals_match_receipts(bills):
    assert bills[0]["totalUSD"] == pytest.approx(14152.97)
    assert bills[0]["totalPEN"] == pytest.approx(52640.85)
    assert bills[5]["totalUSD"] == pytest.approx(39209.65)
    assert bills[5]["maxDemandHfpKw"] == pytest.approx(676.52)


def test_september_anomaly_is_energy_price(bills):
    """El total en US$ de setiembre (≈ 2,8× abril) se explica por el precio unitario de la energía, no por el volumen."""
    ratio = bills[5]["totalUSD"] / bills[0]["totalUSD"]
    price = bills[5]["energyPriceUSDperMWh"] / bills[0]["energyPriceUSDperMWh"]
    vol = bills[5]["energyBrgMWh"] / bills[0]["energyBrgMWh"]
    assert ratio > 2.5 and price > 3.0 and vol < 1.0


def test_prices_sane(prices):
    assert 0.25 < prices.marginal_avg < 0.40
    assert prices.marginal_prespike < prices.marginal_avg < prices.marginal_last
    assert 55 < prices.kw_price < 65 and prices.kw_price_with_vad > prices.kw_price + 14
    assert 0.5 < prices.avg_all_in_pen_kwh < 0.6
