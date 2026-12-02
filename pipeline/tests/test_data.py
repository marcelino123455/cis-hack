"""Pruebas de cordura del pipeline (requieren data/raw; se omiten si no está)."""
from __future__ import annotations

import numpy as np
import pytest

import core
from core import HVAC_CHILDREN, LIGHTS, fill_gaps_typical, month_sums


def test_cleaning_counts(ds):
    assert ds.quality["duplicateKeys"] == 785
    assert ds.quality["rowsClean"] < ds.quality["rowsRaw"]
    # sin negativos grandes ni NaN en lugar de ceros en equipos apagados
    for i in ds.ids:
        x = ds.kw[i]
        assert np.nanmin(x) >= 0.0, i


def test_hvac_children_sum_to_tg_tr2(ds):
    """Jerarquía: TG-TR2 = Σ 8 hijos (correlación ≥ 0,99 y energía dentro de 3 %)."""
    kids = sum(np.nan_to_num(ds.kw[i]) for i in HVAC_CHILDREN)
    parent = ds.kw["tg-tr2"]
    ok = ~np.isnan(parent) & np.all([~np.isnan(ds.kw[i]) for i in HVAC_CHILDREN], axis=0)
    assert np.corrcoef(kids[ok], parent[ok])[0, 1] > 0.99
    assert abs(kids[ok].sum() / parent[ok].sum() - 1) < 0.03


def test_light_submeters_read_above_tg_tr1(ds):
    s = sum(fill_gaps_typical(ds.kw[i]).sum() for i in LIGHTS)
    ratio = s / fill_gaps_typical(ds.kw["tg-tr1"]).sum()
    assert 1.03 < ratio < 1.15          # los sub-medidores por pinza leen ~8 % más


def test_tta_normal_close_to_tge(ds):
    a, b = fill_gaps_typical(ds.kw["tta-normal"]).sum(), fill_gaps_typical(ds.kw["tge"]).sum()
    assert abs(a / b - 1) < 0.08


def test_emergency_grid_is_zero(ds):
    assert np.nanmax(ds.kw["tta-emergency"]) < 0.1


def test_kwh_matches_meter_counters(ds):
    """kWh de cada punto (∫ potencia) ≈ Δ del contador de energía activa (±2 %)."""
    rows = ds.con.execute("""
        select id, sum(case when dlt >= 0 and dlt < 2000 then dlt else 0 end)
        from (select id, e_kwh - lag(e_kwh) over (partition by id order by ts) dlt, ts from minute) group by 1
    """).fetchall()
    cnt = dict(rows)
    for i in ds.ids:
        if cnt[i] < 5000:
            continue
        integ = fill_gaps_typical(ds.kw[i]).sum()
        assert abs(integ / cnt[i] - 1) < 0.02, (i, integ, cnt[i])


def test_coverage_about_82_percent(facts, bills):
    meas = facts.total_measured_kwh_by_month()
    brg = np.array([b["energyBrgMWh"] for b in bills]) * 1000
    cov = meas / brg
    assert np.all((cov > 0.79) & (cov < 0.85))


def test_hp_definition_reproduces_bill_split(facts, bills):
    import summary
    v = summary.hp_validation(facts, bills)
    best = v["ranking"][0]
    assert "lunes a sábado, sin feriados" in best["definition"]
    assert best["rmsErrorPct"] < 1.5


def test_store_hours_inferred(facts):
    h = facts.store_hours()
    assert (h["openHour"], h["closeHour"]) == (10, 22)


def test_reactive_measured_close_to_bill(ds, facts, bills):
    import summary, prices as pr, core as c
    q = summary.build_quality(ds, facts, pr.compute_prices(bills, 3.5), bills, c.load_catalog())
    for r in q["reactiveCheck"]:
        assert 0.65 < r["measuredExcessOver30pct"] / r["billedExcessKvarh"] < 1.0
