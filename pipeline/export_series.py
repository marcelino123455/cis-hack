"""Fase A: catalog / hourly / profiles / monthly / topology."""
from __future__ import annotations

import numpy as np

from core import (DOW, HOUR, IS_WEEKDAY, MONTH, MONTHS, N_HOURS, START, Dataset, fill_gaps_typical, month_sums)
from io_utils import round_list
from tariff import HFP_MASK, HP_MASK


def hourly_json(ds: Dataset) -> dict:
    out = {"startISO": START.strftime("%Y-%m-%dT%H:%M:%S") + "-05:00", "hours": N_HOURS,
           "kw": {i: round_list(ds.kw[i], 2) for i in ds.ids}}
    kvar = {i: round_list(ds.kvar[i], 1) for i in ds.ids if not np.all(np.isnan(ds.kvar[i]))}
    if kvar:
        out["kvar"] = kvar
    return out


def _profile_one(x: np.ndarray) -> dict:
    wk, we, p10, p90 = [], [], [], []
    for h in range(24):
        a = x[(HOUR == h) & IS_WEEKDAY]
        b = x[(HOUR == h) & ~IS_WEEKDAY]
        a = a[~np.isnan(a)]
        b = b[~np.isnan(b)]
        wk.append(float(a.mean()) if len(a) else 0.0)
        we.append(float(b.mean()) if len(b) else 0.0)
        p10.append(float(np.percentile(a, 10)) if len(a) else 0.0)
        p90.append(float(np.percentile(a, 90)) if len(a) else 0.0)
    r = lambda v: [round(t, 2) for t in v]
    return {"weekday": r(wk), "weekend": r(we), "p10": r(p10), "p90": r(p90)}


def profiles_json(ds: Dataset) -> dict:
    return {i: _profile_one(ds.kw[i]) for i in ds.ids}


def peak_15min_by_month(ds: Dataset) -> dict[str, list[float]]:
    """Pico de demanda de 15 minutos (kW) por equipo y mes (promedio de 15 min con >= 8 minutos con dato)."""
    rows = ds.con.execute("""
        select id, strftime(b, '%Y-%m') m, max(kw) from (
            select id, time_bucket(interval 15 minute, ts) b, avg(kw) kw, count(kw) n from minute group by 1, 2
        ) where n >= 8 group by 1, 2
    """).fetchall()
    out = {i: [0.0] * len(MONTHS) for i in ds.ids}
    for i, m, v in rows:
        if m in MONTHS and v is not None:
            out[i][MONTHS.index(m)] = float(v)
    return out


def monthly_json(ds: Dataset) -> dict:
    peaks = peak_15min_by_month(ds)
    pts = {}
    for i in ds.ids:
        x = fill_gaps_typical(ds.kw[i])
        pts[i] = {
            "kwh": [round(v) for v in month_sums(x)],
            "peakKw": [round(v, 1) for v in peaks[i]],
            "hpKwh": [round(v) for v in month_sums(np.where(HP_MASK, x, 0.0))],
            "hfpKwh": [round(v) for v in month_sums(np.where(HFP_MASK, x, 0.0))],
        }
    return {"months": MONTHS, "points": pts}


# ───────────────────────── Topología (unifilar) ─────────────────────────

def topology_json(catalog: dict) -> dict:
    eq = {e["id"]: e for e in catalog["equipment"]}
    level = {"grid": 0, "mv-cell": 1, "tr-1": 2, "tr-2": 2, "generator": 2}

    def lvl(i: str) -> int:
        if i in level:
            return level[i]
        p = eq[i]["parentId"]
        level[i] = lvl(p) + 1
        return level[i]

    nodes = []
    for e in catalog["equipment"]:
        nodes.append({"id": e["id"], "label": e["short"], "sublabel": e["name"], "kind": e["kind"],
                      "level": lvl(e["id"]), "equipmentId": e["id"]})
    edges = [{"from": e["parentId"], "to": e["id"]} for e in catalog["equipment"] if e["parentId"]]
    # El conmutador (TTA) entrega al tablero de emergencia tanto desde la red normal como desde el generador.
    edges.append({"from": "tta-emergency", "to": "tge"})
    return {"nodes": nodes, "edges": edges}
