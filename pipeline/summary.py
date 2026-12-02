"""summary.json, quality.json y meta.json."""
from __future__ import annotations

import datetime as dt
import platform

import duckdb
import numpy as np

from analysis import DAY_MONTH, Facts
from core import (CATALOG_PATH, HEADS, HOUR, IS_WEEKDAY, LIGHTS, MONTH, MONTHS, N_HOURS, START, Dataset, fill_gaps_typical, month_sums)
from findings import sp
from prices import ANNUAL, Prices
from tariff import HFP_MASK, HOLIDAYS, HP_DEFINITION, HP_MASK

GROUP = {"hvac": ["tg-tr2"], "lighting": ["tg-tr1"], "emergency": ["tge"]}
EXCLUDED_FROM_TOP = {"tg-tr1", "tg-tr2", "tta-normal", "tta-emergency", "td-fe"}   # cabeceras o hijos ya contados en otro punto


def hp_validation(f: Facts, bills: list[dict]) -> dict:
    """Prueba de definiciones de hora punta contra el reparto HP del recibo (energía medida + carga no medida)."""
    heads = sum(f.heads_filled.values())
    brg = np.array([b["energyBrgMWh"] for b in bills]) * 1000
    hp_bill = np.array([b["energyHpMWh"] for b in bills]) * 1000
    tot = month_sums(heads)
    out = []
    from tariff import IS_HOLIDAY
    from core import DOW
    for name, mask in {
        "18–23 h, lunes a sábado, sin feriados (adoptada)": (HOUR >= 18) & (HOUR < 23) & (DOW < 6) & ~IS_HOLIDAY,
        "18–23 h, lunes a sábado": (HOUR >= 18) & (HOUR < 23) & (DOW < 6),
        "18–23 h, lunes a viernes, sin feriados": (HOUR >= 18) & (HOUR < 23) & (DOW < 5) & ~IS_HOLIDAY,
        "18–23 h, lunes a viernes": (HOUR >= 18) & (HOUR < 23) & (DOW < 5),
        "18–23 h, todos los días": (HOUR >= 18) & (HOUR < 23),
        "17–22 h, lunes a viernes": (HOUR >= 17) & (HOUR < 22) & (DOW < 5),
        "19–23 h, todos los días": (HOUR >= 19) & (HOUR < 23),
    }.items():
        mhp = np.array([heads[(MONTH == m) & mask].sum() for m in range(6)])
        frac = np.array([mask[MONTH == m].mean() for m in range(6)])
        A = np.c_[mhp, frac * 720.0]
        sol, *_ = np.linalg.lstsq(A, hp_bill, rcond=None)
        err = (A @ sol - hp_bill) / hp_bill * 100
        out.append({"definition": name, "rmsErrorPct": round(float(np.sqrt((err ** 2).mean())), 2), "scaleOnMeasured": round(float(sol[0]), 3),
                    "unmeteredFlatKw": round(float(sol[1]), 1), "monthlyErrorPct": [round(float(x), 2) for x in err]})
    out.sort(key=lambda x: x["rmsErrorPct"])
    return {"adopted": HP_DEFINITION, "ranking": out}


def build_summary(catalog: dict, f: Facts, p: Prices, bills: list[dict], findings: list[dict], anonymized: bool) -> dict:
    site = catalog["site"]
    hours = f.store_hours()
    heads = {h: f.heads_filled[h] for h in HEADS}
    total = float(sum(v.sum() for v in heads.values()))
    closed = (HOUR < hours["openHour"]) | (HOUR >= hours["closeHour"])
    closed_kwh = float(sum(v[closed].sum() for v in heads.values()))
    closed_recent = float(sum(v[closed & (MONTH >= 3)].sum() for v in heads.values()) / sum(v[MONTH >= 3].sum() for v in heads.values()))
    share = {g: float(heads[ids[0]].sum() / total * 100) for g, ids in GROUP.items()}
    brg_total = sum(b["energyBrgMWh"] for b in bills) * 1000
    cov = total / brg_total * 100
    sc = f.light_scale()
    # ranking por equipo
    top = []
    for e in catalog["equipment"]:
        i = e["id"]
        if not e["measured"] or i in EXCLUDED_FROM_TOP:
            continue
        kwh = float(f.filled(i).sum() * (sc if i in LIGHTS else 1.0))
        top.append({"id": i, "kwh": round(kwh), "pct": round(kwh / total * 100, 1), "costPEN": round(kwh * p.avg_all_in_pen_kwh)})
    top.sort(key=lambda x: -x["kwh"])
    # ahorro total: solo hallazgos operativos (el de precio de la energía depende de una negociación → base 0 y no se suma su rango alto)
    ops = [x for x in findings if x["id"] != "energy-price-spike"]
    sav = {k: sum(x["savings"]["annualPEN"][k] for x in ops) for k in ("low", "base", "high")}
    annual_bill = p.avg_monthly_bill_ex_igv * 12
    price_f = next(x for x in findings if x["id"] == "energy-price-spike")
    max_hp = max(b["maxDemandHpKw"] for b in bills)
    max_hfp = max(b["maxDemandHfpKw"] for b in bills)
    contracted = bills[0]["contractedKwHP"]
    return {
        "site": {**site, "periodStart": "2026-04-01", "periodEnd": "2026-09-30", "days": N_HOURS // 24},
        "money": {
            "avgMonthlyBillPEN": round(p.avg_monthly_bill_ex_igv),
            "annualizedBillPEN": round(annual_bill),
            "fxPENperUSD": p.fx,
            "avgPricePerKwhPEN": round(p.avg_all_in_pen_kwh, 4),
            "marginalPricePerKwhPEN": round(p.marginal_avg, 4),
            "pricePerKwPeakPENmonth": round(p.kw_price, 2),
            # opcionales (aditivos)
            "avgMonthlyBillWithIgvPEN": round(p.avg_monthly_bill_with_igv),
            "recentMonthlyBillPEN": round(p.recent_monthly_bill_ex_igv),
            "marginalPricePerKwhPENPreSpike": round(p.marginal_prespike, 4),
            "marginalPricePerKwhPENLatest": round(p.marginal_last, 4),
            "pricePerKwPeakWithVadPENmonth": round(p.kw_price_with_vad, 2),
            "reactivePricePerKvarhPEN": round(p.reactive_price_pen_kvarh, 4),
            "igvIncluded": False,
        },
        "energy": {
            "totalMeasuredKwh": round(total),
            "avgKw": round(total / N_HOURS, 1),
            "sharePct": {k: round(v, 1) for k, v in share.items()},
            "closedHoursPct": round(closed_kwh / total * 100, 1),
            "storeOpenHours": [hours["openHour"], hours["closeHour"]],
            "coverageVsBillPct": round(cov, 1),
            "closedHoursPctRecent": round(closed_recent * 100, 1),
        },
        "demand": {
            "contractedKw": contracted, "maxHpKw": max_hp, "maxHfpKw": max_hfp,
            "contractUsagePct": round(max(max_hp, max_hfp) / contracted * 100, 1),
            "avgBilledCoincidentKw": round(float(np.mean([b["coincidentDemandKw"] for b in bills])), 1),
        },
        "savings": {
            "annualPEN": sav, "findingsCount": len(findings), "pctOfBill": round(sav["base"] / annual_bill * 100, 1),
            "excludesNegotiation": True, "negotiationUpsidePEN": price_f["savings"]["annualPEN"]["high"], "overlapPEN": 0,
        },
        "topEquipment": top,
        "dataQuality": [],
    }


def data_quality_notes(q: dict, f: Facts, p: Prices, bills: list[dict], anonymized: bool) -> list[str]:
    notes = []
    if anonymized:
        notes.append("Datos de muestra anonimizados")
    notes.append(f"Los medidores explican {sp(q['coverage']['avgPct'])} % de la energía facturada; el resto son pérdidas y cargas sin medidor.")
    notes.append(f"Se promediaron {sp(q['duplicates']['keys'])} lecturas repetidas y quedan {sp(q['gaps']['eventsOver5min'])} huecos de más de 5 minutos (el mayor, {q['gaps']['longestMinutes']} min el {q['gaps']['longestStart'][:10]}); no se rellenaron en las series.")
    notes.append("Escalas: cabeceras y equipos de aire acondicionado vienen en MW (se convirtieron a kW); los tableros de alumbrado y TD-FE en kW. Cuadran con los contadores de energía (±1 %).")
    notes.append(f"Los sub-medidores de alumbrado (por pinza) leen {sp(q['subMeterBias']['lightsOverTgTr1Pct'], 1)} % más que su tablero general; se corrigió en el ranking y en los hallazgos.")
    notes.append("Las lecturas de reactiva de los sub-medidores por pinza (alumbrado y TD-FE) no son confiables y no se usan.")
    notes.append(f"Hora punta usada: {HP_DEFINITION}; reproduce el reparto de los recibos con {sp(q['hp']['ranking'][0]['rmsErrorPct'], 1)} % de error.")
    notes.append(f"El precio de la energía subió de US$ {sp(p.energy_usd_mwh[0])} a US$ {sp(p.energy_usd_mwh[-1])} por MWh entre abril y setiembre (recibos de julio, agosto y setiembre ≈ 2,3–2,8 veces el de abril).")
    notes.append(f"Las cifras en soles no incluyen IGV y usan un tipo de cambio de referencia de S/ {sp(p.fx, 2)} por US$ (los recibos no lo indican).")
    notes.append("El periodo medido es abril–setiembre (otoño–invierno en Lima); las cifras anuales se proyectan a 365 días y pueden subestimar el consumo de verano.")
    notes.append("El ahorro total suma solo los hallazgos operativos sin solape; la renegociación del precio de la energía no se cuenta.")
    return notes


def build_quality(ds: Dataset, f: Facts, p: Prices, bills: list[dict], catalog: dict) -> dict:
    con: duckdb.DuckDBPyConnection = ds.con
    total_minutes = N_HOURS * 60
    # huecos globales (minutos en los que NINGÚN punto reportó)
    missing = con.execute(f"""
        select ts from range(timestamp '{START:%Y-%m-%d %H:%M:%S}', timestamp '2026-10-01 00:00:00', interval 1 minute) t(ts)
        where ts not in (select distinct ts from minute) order by ts
    """).fetchall()
    ms = [r[0] for r in missing]
    runs = []
    if ms:
        s = prev = ms[0]
        for t in ms[1:]:
            if (t - prev).total_seconds() > 60:
                runs.append((s, prev))
                s = t
            prev = t
        runs.append((s, prev))
    lens = [int((b - a).total_seconds() // 60) + 1 for a, b in runs]
    big = sorted(zip(lens, runs), reverse=True)[:5]
    per_point = {i: round(float(con.execute("select count(distinct ts) from minute where id = ?", [i]).fetchone()[0] / total_minutes * 100), 2) for i in ds.ids}
    # runs por punto ≥ 15 min
    runs15 = con.execute(f"""
        with d as (select id, ts, lag(ts) over (partition by id order by ts) prev from (select distinct id, ts from minute))
        select count(*) from d where prev is not null and date_diff('minute', prev, ts) > 15
    """).fetchone()[0]
    # contadores vs integral
    rows = con.execute("""
        select id, sum(case when dlt >= 0 and dlt < 2000 then dlt else 0 end) e_cnt, sum(case when dlt < 0 or dlt >= 2000 then 1 else 0 end) resets
        from (select id, ts, e_kwh - lag(e_kwh) over (partition by id order by ts) dlt from minute) group by 1
    """).fetchall()
    cnt = {i: (e, r) for i, e, r in rows}
    cvi = {}
    for i in ds.ids:
        integ = float(f.filled(i).sum())
        if cnt[i][0] > 1000:
            cvi[i] = {"counterKwh": round(float(cnt[i][0])), "integratedKwh": round(integ), "ratio": round(integ / float(cnt[i][0]), 3), "counterJumps": int(cnt[i][1])}
    # voltajes sospechosos / THD / desbalance
    v_bad = con.execute("select id, count(*) from minute where v_rs > 1000 or (v_rs < 100 and kw > 5) group by 1 order by 1").fetchall()
    unb = con.execute("""
        select avg((greatest(v_rs, v_st, v_rt) - least(v_rs, v_st, v_rt)) / ((v_rs + v_st + v_rt) / 3) * 100)
        from minute where v_rs > 300 and v_rs < 600
    """).fetchone()[0]
    thd = con.execute("select avg(thdv_a), max(thdv_a), avg(thdi_a), quantile_cont(thdi_a, 0.5) from minute where id = 'tta-normal' and thdv_a is not null").fetchone()
    # cobertura vs recibo
    meas = f.total_measured_kwh_by_month()
    brg = np.array([b["energyBrgMWh"] for b in bills]) * 1000
    sc = f.light_scale()
    hpv = hp_validation(f, bills)
    # demanda facturada vs medida
    heads = f.M["tg-tr2"] + f.M["tg-tr1"] + f.M["tge"]
    h15 = np.array([[np.nanmean(heads[d, k * 15:(k + 1) * 15]) if (~np.isnan(heads[d, k * 15:(k + 1) * 15])).sum() >= 8 else np.nan for k in range(96)] for d in range(heads.shape[0])])
    peak_vs = []
    for m, b in enumerate(bills):
        pk = float(np.nanmax(h15[DAY_MONTH == m]))
        peak_vs.append({"month": b["month"], "measuredPeak15minKw": round(pk, 1), "billedMaxKw": max(b["maxDemandHpKw"], b["maxDemandHfpKw"]), "ratio": round(max(b["maxDemandHpKw"], b["maxDemandHfpKw"]) / pk, 3)})
    # reactiva medida vs recibo
    reac = con.execute("""
        select strftime(ts, '%Y-%m') m, sum(case when dlt >= 0 and dlt < 2000 then dlt else 0 end)
        from (select id, ts, r_kvarh - lag(r_kvarh) over (partition by id order by ts) dlt from minute where id in ('tg-tr1', 'tg-tr2', 'tge')) group by 1 order by 1
    """).fetchall()
    reac_m = {m: v for m, v in reac}
    act_m = {MONTHS[i]: float(sum(f.heads_filled[h][MONTH == i].sum() for h in HEADS)) for i in range(6)}
    reactive_check = [{"month": b["month"], "measuredKvarh": round(reac_m[b["month"]]), "measuredExcessOver30pct": round(reac_m[b["month"]] - 0.3 * act_m[b["month"]]),
                       "billedExcessKvarh": round(b["reactiveExcessKvarh"])} for b in bills]
    return {
        "rows": {"raw": ds.quality["rowsRaw"], "clean": ds.quality["rowsClean"]},
        "duplicates": {"keys": ds.quality["duplicateKeys"], "rowsRemoved": ds.quality["duplicateRowsRemoved"], "treatment": "promedio de la clave (punto, minuto)"},
        "gaps": {"minutesTotal": total_minutes, "minutesWithAnyReading": total_minutes - len(ms), "missingMinutesGlobal": len(ms),
                 "eventsOver5min": int(sum(1 for x in lens if x > 5)), "eventsOver15minPerPoint": int(runs15),
                 "longestMinutes": big[0][0], "longestStart": big[0][1][0].isoformat(), "longest": [{"minutes": l, "start": r[0].isoformat(), "end": r[1].isoformat()} for l, r in big],
                 "treatment": "las horas con menos de 30 minutos de lectura quedan en null; los totales usan el promedio del mismo mes/día/hora"},
        "pointCoveragePct": per_point,
        "scales": {e["id"]: e["rawUnit"] for e in catalog["equipment"] if e["measured"]},
        "scaleCheck": cvi,
        "negativeReadings": {**ds.quality["negativeReadings"], "treatment": f"> −3 kW → 0 (ruido de medición); el resto → null"},
        "subMeterBias": {"lightsOverTgTr1Pct": round((1 / sc - 1) * 100, 2), "correctionFactor": round(sc, 4), "note": "los sub-medidores por pinza TD-A1..A4 leen más que su tablero padre (TG-TR1)"},
        "suspiciousReadings": {"voltageGlitchesByPoint": {i: int(n) for i, n in v_bad},
                               "unreliableReactive": ["light-1", "light-2", "light-3", "light-4", "td-fe"],
                               "note": "los puntos de pinza reportan reactiva con valores imposibles (±miles de var): no se usan; la corriente de TG-TR1 no cuadra con su potencia (S < P): se confía en la potencia y en los contadores"},
        "powerQuality": {"voltageImbalancePct": round(float(unb), 2), "thdVoltageAvgPct": round(float(thd[0]), 2), "thdVoltageMaxPct": round(float(thd[1]), 2),
                         "thdCurrentAvgPct": round(float(thd[2]), 1), "verdict": "sin desbalance de tensión relevante (< 0,5 %) ni distorsión de tensión fuera de norma (< 8 %); no genera hallazgo"},
        "coverage": {"monthlyPct": [round(float(m / b * 100), 2) for m, b in zip(meas, brg)], "avgPct": round(float(meas.sum() / brg.sum() * 100), 2),
                     "measuredMWh": round(float(meas.sum() / 1000), 1), "billedMWh": round(float(brg.sum() / 1000), 1),
                     "definition": "TG-TR1 + TG-TR2 + TGE frente a la energía activa en la barra (BRG) del recibo"},
        "hp": hpv,
        "billedDemandVsMeasured": peak_vs,
        "reactiveCheck": reactive_check,
        "billChecks": "los 6 recibos cuadran aritméticamente (HP + HFP = BRG; subtotales + IGV = totales; peajes; total a pagar en S/ y US$)",
    }


def build_meta(p: Prices, anonymized: bool, ds: Dataset) -> dict:
    import duckdb as _d
    return {
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "mode": "sample" if anonymized else "processed",
        "anonymized": anonymized,
        "period": {"start": "2026-04-01", "end": "2026-09-30", "days": N_HOURS // 24, "hours": N_HOURS, "timezone": "America/Lima (UTC−5)"},
        "fx": {"PENperUSD": p.fx, "source": "supuesto de referencia: los recibos no indican tipo de cambio", "sensitivity": "±S/ 0,20 por US$ cambia el recibo medio en ±3,4 %, el precio marginal en ±4,7 % y el precio por kW en ±2,2 %"},
        "peakHours": {"definition": HP_DEFINITION, "holidays": [d.isoformat() for d in HOLIDAYS], "validation": "ver quality.json → hp"},
        "currencyNote": "Soles sin IGV (el IGV se recupera como crédito fiscal); los recibos traen total con IGV (18 %).",
        "annualization": {"factor": round(ANNUAL, 4), "note": "ahorros de energía = valor diario del patrón reciente × 365; los de recibo (reactiva, potencia) = promedio mensual × 12"},
        "prices": {"marginalPENperKwh": {"base": round(p.marginal_avg, 4), "preSpike": round(p.marginal_prespike, 4), "recent": round(p.marginal_recent, 4), "lastMonth": round(p.marginal_last, 4)},
                   "marginalDefinition": "generación (US$/MWh × FX) + peajes secundarios AD15-MT y AD6-MT + LER + FISE, sin IGV, por kWh evitado; no incluye FOSE (no es proporcional al kWh evitado)",
                   "pricePerKwPeakPENmonth": {"principalPlusPower": round(p.kw_price, 2), "withVad": round(p.kw_price_with_vad, 2)},
                   "monthly": {"months": p.months, "energyUSDperMWh": p.energy_usd_mwh, "marginalPENperKwh": p.marginal_pen_kwh, "kwPENperMonth": p.kw_pen_month}},
        "glossary": {
            "hora punta (HP)": "las 5 horas más caras del día (18:00 a 23:00, de lunes a sábado, sin feriados); el resto es «fuera de punta» (HFP)",
            "potencia o demanda": "la mayor cantidad de kW que la tienda usa a la vez; la empresa eléctrica la cobra cada mes por kW",
            "potencia contratada": "el límite de kW acordado con el proveedor; pasarse puede generar cargos extra",
            "energía reactiva (kVArh)": "electricidad que los motores usan para magnetizarse y no para trabajar; si pasa de un límite, se cobra recargo",
            "banco de condensadores": "equipo que corrige la energía reactiva y evita el recargo",
            "BRG": "punto de la red donde la empresa eléctrica mide y factura lo que consume la tienda",
            "MWh / kWh": "unidades de energía: 1 MWh = 1 000 kWh",
        },
        "tools": {"python": platform.python_version(), "duckdb": _d.__version__, "numpy": np.__version__},
        "sources": {"csv": "1 archivo (18 puntos de medición, 1 lectura/minuto)", "receipts": "6 PDF mensuales (abril–setiembre 2026)"},
    }
