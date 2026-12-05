"""Hallazgos de ahorro. Cada cifra sale de los datos con fórmula reproducible y rango low/base/high.

Reglas: lo conservador gana (el caso base usa el patrón reciente y el precio promedio ponderado); lo que no se sostiene con los
datos se descarta o queda con confianza baja. Los textos están pensados para un gerente sin formación técnica.
"""
from __future__ import annotations

import numpy as np

from analysis import DAY_DOW, DAY_MONTH, DAYS, Facts, hhmm
from core import HOUR, IS_WEEKDAY, LIGHTS, MONTH, MONTHS, N_HOURS
from prices import ANNUAL, Prices

MES = {"2026-04": "abril", "2026-05": "mayo", "2026-06": "junio", "2026-07": "julio", "2026-08": "agosto", "2026-09": "setiembre"}


def sp(n: float, nd: int = 0) -> str:
    """Formato de número con espacio como separador de miles y coma decimal (es-PE)."""
    # Espacio duro (U+00A0) para que una cifra como «6 000» nunca se parta entre dos líneas.
    s = f"{n:,.{nd}f}".replace(",", "\u00a0").replace(".", ",")
    return s


def soles(n: float) -> str:
    return f"S/\u00a0{sp(round(n, -2) if abs(n) >= 1000 else round(n))}"


def sol_ex(n: float) -> str:
    """S/ con separador de miles y sin redondear a centenas (para evidencias)."""
    return f"S/\u00a0{sp(round(n))}"


def hm(minute: float) -> str:
    """Hora legible para el texto (9:00, 8:45), redondeada a 5 minutos."""
    m = int(round(minute / 5.0) * 5)
    return f"{m // 60}:{m % 60:02d}"


def r100(x: float) -> int:
    return int(round(x / 100.0) * 100)


def rng(low: float, base: float, high: float) -> dict:
    return {"low": r100(low), "base": r100(base), "high": r100(high)}


def series24(a, nd: int = 1) -> list[float]:
    return [round(float(v), nd) for v in a]


# ───────────────────────── helpers de series ─────────────────────────

def minute_profile_hourly(M: np.ndarray, day_sel: np.ndarray, modify=None) -> np.ndarray:
    """Perfil horario (24 valores) a partir de la matriz minuto a minuto (DAYS, 1440), con modificación opcional del perfil medio por minuto."""
    prof = np.nanmean(M[day_sel], axis=0)
    if modify is not None:
        prof = modify(prof.copy())
    return np.array([np.nanmean(prof[h * 60:(h + 1) * 60]) for h in range(24)])


# ───────────────────────── F1: arranque anticipado del aire ─────────────────────────

def f_early_start(f: Facts, p: Prices) -> dict:
    cut_base, cut_low = 9 * 60 + 30, 9 * 60 + 15
    e_recent_30, _ = f.hvac_energy_before(cut_base, [3, 4, 5])
    e_all_30, _ = f.hvac_energy_before(cut_base)
    e_recent_15, _ = f.hvac_energy_before(cut_low, [3, 4, 5])
    e_before_open, e_open_series = f.hvac_energy_before(600)
    k_low, k_base, k_high = 0.60, 0.80, 0.90
    kwh_low = e_recent_15 * k_low * 365
    kwh_base = e_recent_30 * k_base * 365
    kwh_high = e_all_30 * k_high * 365
    pen = rng(kwh_low * p.marginal_avg, kwh_base * p.marginal_avg, kwh_high * p.marginal_avg)

    st = f.hvac_start_minutes()
    st_recent = st[np.isin(DAY_MONTH, [3, 4, 5])]
    st_early = st[np.isin(DAY_MONTH, [0, 1, 2])]
    pct_before_9 = float(np.mean(st[~np.isnan(st)] < 9 * 60) * 100)
    # ¿la carga después de abrir depende del arranque? (días de semana)
    post = f.hvac_kw_between(600, 690)
    wk = DAY_DOW < 5
    early = wk & (st < 8 * 60 + 50)
    late = wk & (st >= 9 * 60 + 15) & (st < 10 * 60)
    kw_early, kw_late = float(np.nanmean(post[early])), float(np.nanmean(post[late]))
    n_late = int(late.sum())

    # perfil: hoy (jul–set, L–V) vs propuesto (el aire arranca a las 9:30)
    base_kw = float(np.nanmedian(f.M["tg-tr2"][:, 120:300]))
    sel = np.isin(DAY_MONTH, [3, 4, 5]) & wk
    now = minute_profile_hourly(f.M["tg-tr2"], sel)
    prop = minute_profile_hourly(f.M["tg-tr2"], sel, lambda pr: np.where(np.arange(1440) < cut_base, np.minimum(pr, base_kw), pr))
    chart = {"type": "hourly-profile", "yLabel": "kW del aire acondicionado", "highlightHours": [7, 10],
             "series": [{"label": "Hoy", "values": series24(now), "kind": "now"}, {"label": "Propuesto (arranque 9:30)", "values": series24(prop), "kind": "target"}]}

    inv = {"low": 0, "high": 1500}
    payback = round(inv["high"] / (pen["base"] / 12.0), 1) if pen["base"] else None
    return {
        "id": "hvac-early-start",
        "title": "El aire acondicionado arranca antes de lo necesario",
        "headline": f"Arrancarlo a las 9:30 podría ahorrar unos {soles(pen['base'])} al año",
        "explanation": (
            f"Los enfriadores y las unidades de aire se prenden hacia las {hm(np.nanmedian(st[np.isin(DAY_MONTH, [4, 5])]))}–{hm(np.nanmedian(st[DAY_MONTH == 3]))} (en abril–junio, a veces desde las 7:00), pero la tienda abre a las 10:00. "
            f"Ese frío anticipado consume unos {sp(e_recent_30)} kWh al día antes de las 9:30. "
            f"En {n_late} días el aire arrancó recién entre las 9:15 y las 10:00 y el consumo después de abrir fue el mismo ({sp(kw_late)} kW frente a {sp(kw_early)} kW), así que no se ve que arrancar antes rinda."
        ),
        "category": "horarios",
        "equipmentIds": ["chiller-1", "chiller-2", "ahu-1", "ahu-2", "pump-primary", "pump-secondary"],
        "savings": {"annualPEN": pen, "annualKwh": int(round(kwh_base, -2))},
        "effort": "bajo",
        "investmentPEN": inv,
        "paybackMonths": payback,
        "confidence": "media",
        "evidence": [
            {"label": "Hora típica de arranque del aire (jul–set)", "value": f"{hhmm(np.nanmedian(st_recent))} (rango habitual {hhmm(np.nanpercentile(st_recent, 10))}–{hhmm(np.nanpercentile(st_recent, 90))})"},
            {"label": "Hora típica de arranque (abr–jun)", "value": f"{hhmm(np.nanmedian(st_early))}, con {int(np.sum(st_early < 8 * 60))} días antes de las 8:00"},
            {"label": "Hora de apertura según las luces", "value": "10:00"},
            {"label": "Energía del aire antes de las 9:30", "value": f"{sp(e_recent_30)} kWh/día (jul–set) · {sp(e_all_30)} kWh/día (6 meses)"},
            {"label": "Energía del aire antes de abrir (6 meses)", "value": f"{sp(np.nansum(e_open_series) / 1000, 1)} MWh · {sp(e_before_open / (np.nanmean(f.ds.kw['tg-tr2'][:]) * 24) * 100)} % del consumo diario del aire"},
            {"label": "Carga del aire de 10:00 a 11:30", "value": f"{sp(kw_early)} kW si arrancó temprano · {sp(kw_late)} kW si arrancó 9:15–10:00"},
            {"label": "Días con arranque antes de las 9:00", "value": f"{sp(pct_before_9)} %"},
        ],
        "actions": [
            "Pedir a mantenimiento que programe el arranque de los chillers y de las unidades de aire a las 9:15–9:30, en lugar de las 8:45–9:00 (o antes).",
            "Prender primero el Chiller 1 y 15 minutos después el Chiller 2: así no se arranca todo a la vez.",
            "Probar dos semanas anotando la temperatura de los pisos a las 10:00; si hay quejas, adelantar 15 minutos y comparar.",
        ],
        "assumptions": [
            f"Ahorro neto = energía evitada × {int(k_low * 100)}–{int(k_high * 100)} %: se supone que el resto hay que recuperarlo después de abrir (los datos no muestran esa recuperación).",
            "No hay temperatura interior ni exterior en los datos: el confort no se puede comprobar, por eso la confianza es media.",
            "El caso base usa el arranque de julio a setiembre; en abril–junio se arrancaba más temprano y el ahorro sería mayor. Abril–setiembre es invierno en Lima: en verano el pre-enfriamiento puede ser más necesario.",
            f"Precio de referencia S/ {sp(p.marginal_avg, 2)} por kWh (promedio ponderado abril–setiembre, sin IGV, tipo de cambio S/ {sp(p.fx, 2)} por US$).",
        ],
        "chart": chart,
        "calc": {
            "formula": "ahorro_S/año = energía_aire_antes_de_las_9:30 (kWh/día, sobre la base nocturna) × k_neto × 365 × precio_marginal",
            "inputs": {"e_antes_9:30_jul-set_kWh_dia": round(e_recent_30, 1), "e_antes_9:30_6meses_kWh_dia": round(e_all_30, 1),
                       "e_antes_9:15_jul-set_kWh_dia": round(e_recent_15, 1), "k_neto_low/base/high": f"{k_low}/{k_base}/{k_high}",
                       "precio_marginal_S/kWh": round(p.marginal_avg, 4), "kWh_anuales_low/base/high": f"{int(kwh_low)}/{int(kwh_base)}/{int(kwh_high)}"},
        },
    }


# ───────────────────────── F2: hora extra de aire desde agosto ─────────────────────────

def f_late_stop(f: Facts, p: Prices) -> dict:
    t2 = f.filled("tg-tr2")
    h21 = lambda ms: float(np.mean([t2[(MONTH == m) & (HOUR == 21)].mean() for m in ms]))
    ref = h21([0, 1, 2])                      # abr–jun: apagado hacia las 21:00
    now_ = h21([4, 5])                        # ago–set
    jul = h21([3])
    avoid = max(now_ - ref, 0.0)              # kWh por día en la hora 21–22
    k_low, k_base, k_high = 0.5, 0.75, 1.0
    kwh = [avoid * k * 365 for k in (k_low, k_base, k_high)]
    pen = rng(*[x * p.marginal_avg for x in kwh])

    # componentes de esa hora (ago–set)
    comp = {}
    for i in ["chiller-1", "pump-primary", "pump-secondary", "hvac-sub", "ahu-1", "ahu-2"]:
        x = f.filled(i)
        comp[i] = float(np.mean([x[(MONTH == m) & (HOUR == 21)].mean() for m in (4, 5)]))
    # Las mismas bombas a las 21:00 en abr–jun (antes del cambio), calculadas y no escritas a mano.
    ref_pumps = sum(float(np.mean([f.filled(i)[(MONTH == m) & (HOUR == 21)].mean() for m in (0, 1, 2)])) for i in ("pump-primary", "pump-secondary"))
    c1 = f.M["chiller-1"]
    after = lambda ms: float(np.mean(np.nanmean(c1[np.isin(DAY_MONTH, ms)][:, 21 * 60 + 30:21 * 60 + 45], axis=1) > 20) * 100)
    stop = f.hvac_stop_minutes()
    # perfil
    sel_now = np.isin(MONTH, [4, 5]) & IS_WEEKDAY
    now = np.array([t2[sel_now & (HOUR == h)].mean() for h in range(24)])
    prop = now.copy()
    prop[21] = ref
    chart = {"type": "hourly-profile", "yLabel": "kW del aire acondicionado", "highlightHours": [21, 22],
             "series": [{"label": "Hoy (ago–set)", "values": series24(now), "kind": "now"}, {"label": "Propuesto (apagado 21:00)", "values": series24(prop), "kind": "target"}]}
    inv = {"low": 0, "high": 1000}
    return {
        "id": "hvac-late-stop",
        "title": "Desde agosto el aire trabaja una hora más",
        "headline": f"Volver al apagado de las 21:00 podría ahorrar unos {soles(pen['base'])} al año",
        "explanation": (
            f"Hasta julio el aire acondicionado se apagaba hacia las 21:00. Desde agosto las bombas de agua helada siguen hasta las 22:00 y el Chiller 1 queda prendido en {sp(after([4, 5]))} % de los días, "
            f"aunque la tienda cierra a las 22:00 y la gente ya se está yendo. Esa última hora consume unos {sp(now_)} kW en promedio, frente a {sp(ref)} kW en abril–junio."
        ),
        "category": "horarios",
        "equipmentIds": ["chiller-1", "pump-primary", "pump-secondary", "hvac-sub"],
        "savings": {"annualPEN": pen, "annualKwh": int(round(kwh[1], -2))},
        "effort": "bajo",
        "investmentPEN": inv,
        "paybackMonths": round(inv["high"] / (pen["base"] / 12.0), 1) if pen["base"] else None,
        "confidence": "media",
        "evidence": [
            {"label": "Potencia del aire de 21:00 a 22:00", "value": f"{sp(ref)} kW (abr–jun) · {sp(jul)} kW (jul) · {sp(now_)} kW (ago–set)"},
            {"label": "Bombas de agua helada a las 21:00 (ago–set)", "value": f"{sp(comp['pump-primary'] + comp['pump-secondary'])} kW (antes ≈ {sp(ref_pumps, 1)} kW)"},
            {"label": "Chiller 1 prendido pasadas las 21:30", "value": f"{sp(after([0, 1, 2, 3]))} % de los días hasta julio · {sp(after([4, 5]))} % en ago–set"},
            {"label": "Hora de cierre de la tienda", "value": "22:00"},
            {"label": "Energía evitable por día", "value": f"{sp(avoid)} kWh"},
        ],
        "actions": [
            "Pedir a mantenimiento que vuelva a programar el apagado de chillers, bombas y unidades de aire a las 21:00 (como hasta julio).",
            "Confirmar quién cambió el horario en agosto y si fue por una queja de calor; si lo fue, probar con apagar solo el Chiller 1 y dejar las bombas.",
            "Revisar la programación una vez al mes para que no vuelva a correrse.",
        ],
        "assumptions": [
            "La hora extra puede ser una decisión deliberada de confort; los datos solo muestran que el cambio ocurrió en agosto.",
            f"Se supone que {int(k_low * 100)}–{int(k_high * 100)} % de esa hora se puede evitar volviendo al patrón de abril–junio.",
            "Se anualiza el patrón de agosto–setiembre (2 meses); si el horario se corrige solo, el ahorro desaparece.",
            f"Precio de referencia S/ {sp(p.marginal_avg, 2)} por kWh (sin IGV).",
        ],
        "chart": chart,
        "calc": {
            "formula": "ahorro_S/año = (kW_21–22h_ago–set − kW_21–22h_abr–jun) × k × 365 × precio_marginal",
            "inputs": {"kW_21-22_ago-set": round(now_, 1), "kW_21-22_abr-jun": round(ref, 1), "kWh_evitables_dia": round(avoid, 1),
                       "k_low/base/high": f"{k_low}/{k_base}/{k_high}", "precio_marginal_S/kWh": round(p.marginal_avg, 4)},
        },
    }


# ───────────────────────── F3: luces de noche ─────────────────────────

def f_night_lights(f: Facts, p: Prices) -> dict:
    sc = f.light_scale()
    night = (HOUR >= 23) | (HOUR < 8)
    per_floor = {i: f.filled(i) * sc for i in LIGHTS}
    tot = sum(per_floor.values())
    by_month = [float(tot[night & (MONTH == m)].sum()) for m in range(6)]
    e_recent = sum(by_month[3:]) / 92.0 * 365                 # kWh/año con el patrón jul–set
    e_all = sum(by_month) / 183.0 * 365
    share = {i: float(per_floor[i][night].sum() / tot[night].sum()) for i in LIGHTS}
    unavoid = 0.25
    kwh = [e_recent * 0.5, e_recent * (1 - unavoid), e_all * 0.8]
    pen = rng(*[x * p.marginal_avg for x in kwh])
    # noches con las luces prendidas
    L1_6 = tot.reshape(-1, 24)[:, 1:6].mean(axis=1)
    mon = MONTH.reshape(-1, 24)[:, 0]
    n_on = [int((L1_6[mon == m] > 20).sum()) for m in range(6)]
    n_all = [int((mon == m).sum()) for m in range(6)]
    on_early, on_late = sum(n_on[:3]), sum(n_on[3:])
    quiet = float(np.median(L1_6[L1_6 < 5]))
    # perfil
    wk = IS_WEEKDAY
    now = np.array([tot[wk & (HOUR == h)].mean() for h in range(24)])
    q10 = np.array([np.percentile(tot[wk & (HOUR == h)], 10) for h in range(24)])
    prop = now.copy()
    for h in list(range(0, 8)) + [23]:
        prop[h] = min(now[h], q10[h])
    chart = {"type": "hourly-profile", "yLabel": "kW de iluminación (4 pisos)", "highlightHours": [0, 8],
             "series": [{"label": "Hoy (promedio)", "values": series24(now), "kind": "now"}, {"label": "Propuesto (noche tranquila)", "values": series24(prop), "kind": "target"}]}
    inv = {"low": 500, "high": 4000}
    return {
        "id": "night-lights",
        "title": "Luces encendidas de madrugada, sobre todo piso 2",
        "headline": f"Apagar las luces nocturnas podría ahorrar unos {soles(pen['base'])} al año",
        "explanation": (
            f"Entre las 23:00 y las 8:00, con la tienda cerrada, hubo noches en que las luces de los pisos quedaron casi al máximo; el piso 2 explica {sp(share['light-2'] * 100)} % de esa energía. "
            f"En abril–junio pasó en {on_early} de {sum(n_all[:3])} noches; desde julio bajó a {on_late} de {sum(n_all[3:])}, pero sigue ocurriendo. "
            f"Una noche tranquila gasta solo unos {sp(quiet, 1)} kW en luces."
        ),
        "category": "iluminacion",
        "equipmentIds": ["light-2", "light-1", "light-3", "light-4"],
        "savings": {"annualPEN": pen, "annualKwh": int(round(kwh[1], -2))},
        "effort": "bajo",
        "investmentPEN": inv,
        "paybackMonths": round(((inv["low"] + inv["high"]) / 2) / (pen["base"] / 12.0), 1) if pen["base"] else None,
        "confidence": "media",
        "evidence": [
            {"label": "Energía de luces de 23:00 a 8:00 por mes (MWh)", "value": " · ".join(f"{MES[MONTHS[m]][:3]} {sp(by_month[m] / 1000, 1)}" for m in range(6))},
            {"label": "Parte del piso 2 en esa energía", "value": f"{sp(share['light-2'] * 100)} % (pisos 1, 3 y 4: {sp(share['light-1'] * 100)} %, {sp(share['light-3'] * 100)} %, {sp(share['light-4'] * 100)} %)"},
            {"label": "Noches con más de 20 kW de luces (1:00–6:00)", "value": f"{on_early} de {sum(n_all[:3])} (abr–jun) · {on_late} de {sum(n_all[3:])} (jul–set)"},
            {"label": "Noche tranquila (luces de seguridad)", "value": f"{sp(quiet, 1)} kW"},
            {"label": "Luces antes de abrir y después de cerrar", "value": "suben desde las 9:35 y bajan hasta cerca de las 23:00"},
        ],
        "actions": [
            "Pedir a seguridad o limpieza una ronda de apagado a las 23:00 y registrar qué piso queda prendido (empezar por el piso 2).",
            "Instalar un temporizador o control horario en los tableros de alumbrado TD-A1 a TD-A4 que corte las luces de la sala de ventas entre las 23:00 y las 8:00 y deje solo las de emergencia.",
            "Si de noche se hacen trabajos (limpieza, reposición), habilitar solo el sector necesario por pocas horas.",
        ],
        "assumptions": [
            f"Se supone que {int(unavoid * 100)} % de la energía nocturna actual es trabajo legítimo (limpieza, reposición) y no se puede evitar.",
            "No sabemos por qué se prenden: las lecturas muestran el consumo, no la causa. En abril–junio el piso 2 llegó a quedar casi al máximo toda la noche.",
            f"Los sub-medidores de los pisos leen {sp((1 / sc - 1) * 100)} % más que su tablero general (TG-TR1); se corrigieron ×{sp(sc, 3)}.",
            f"Caso bajo y base: patrón de julio–setiembre ({sp(e_recent / 1000, 1)} MWh/año de luz nocturna). Caso alto: promedio de 6 meses ({sp(e_all / 1000, 1)} MWh/año). Precio S/ {sp(p.marginal_avg, 2)} por kWh.",
        ],
        "chart": chart,
        "calc": {
            "formula": "ahorro_S/año = energía_luces_23–8h (kWh/año, ajustada a TG-TR1) × (1 − fracción_inevitable) × precio_marginal",
            "inputs": {"kWh_noche_jul-set_anualizado": round(e_recent), "kWh_noche_6meses_anualizado": round(e_all), "fraccion_inevitable": unavoid,
                       "factor_ajuste_pinzas": round(sc, 4), "precio_marginal_S/kWh": round(p.marginal_avg, 4)},
        },
    }


# ───────────────────────── F4: potencia facturada / picos ─────────────────────────

def f_peak_demand(f: Facts, p: Prices, bills: list[dict]) -> dict:
    coinc = [b["coincidentDemandKw"] for b in bills]
    hfp = [b["maxDemandHfpKw"] for b in bills]
    hp = [b["maxDemandHpKw"] for b in bills]
    contract = bills[0]["contractedKwHP"]
    red = {"low": 15, "base": 25, "high": 40}
    kw_pen = {"low": p.kw_price, "base": p.kw_price, "high": p.kw_price_with_vad}
    pen = rng(*[red[k] * kw_pen[k] * 12 for k in ("low", "base", "high")])
    win = slice(18 * 60 + 30, 19 * 60 + 30)
    comp = {i: float(np.nanmean(f.M[i][:, win])) for i in ["tg-tr2", "tg-tr1", "tge"]}
    measured = sum(comp.values())
    # picos mensuales de las cabeceras medidas y estado de los chillers
    heads = f.M["tg-tr2"] + f.M["tg-tr1"] + f.M["tge"]
    h15 = np.array([[np.nanmean(heads[d, k * 15:(k + 1) * 15]) if (~np.isnan(heads[d, k * 15:(k + 1) * 15])).sum() >= 8 else np.nan for k in range(96)] for d in range(DAYS)])
    ratio = []
    for m in range(6):
        sel = np.where(DAY_MONTH == m)[0]
        sub = h15[sel]
        d_i, k_i = np.unravel_index(np.nanargmax(sub), sub.shape)
        d = sel[d_i]
        a, b = k_i * 15, k_i * 15 + 15
        ch = np.nanmean(f.M["chiller-1"][d, a:b]) + np.nanmean(f.M["chiller-2"][d, a:b])
        ratio.append(ch)
    steady = float(np.nanmedian(f.M["chiller-1"][:, 12 * 60:18 * 60] + f.M["chiller-2"][:, 12 * 60:18 * 60]))
    # perfil: total medido
    tot = sum(f.heads_filled.values())
    now = np.array([tot[IS_WEEKDAY & (HOUR == h)].mean() for h in range(24)])
    prop = now.copy()
    prop[18] -= red["base"] / 2.0
    prop[19] -= red["base"] / 2.0
    chart = {"type": "hourly-profile", "yLabel": "kW medidos (todo el edificio)", "highlightHours": [18, 20],
             "series": [{"label": "Hoy", "values": series24(now), "kind": "now"}, {"label": f"Propuesto (−{red['base']} kW de 18:30 a 19:30)", "values": series24(prop), "kind": "target"}]}
    inv = {"low": 0, "high": 5000}
    return {
        "id": "peak-demand",
        "title": "Bajar la carga cuando se mide la potencia",
        "headline": f"Bajar {red['base']} kW entre 18:30 y 19:30 podría ahorrar unos {soles(pen['base'])} al año",
        "explanation": (
            f"Cada mes la empresa eléctrica cobra la «potencia» según lo que la tienda consume entre las 18:45 y las 19:00, cuando todo el país gasta más: entre {sp(min(coinc))} y {sp(max(coinc))} kW en estos 6 meses. "
            f"Cada kW de ese momento cuesta unos S/ {sp(p.kw_price)} al mes. Bajar {red['base']} kW solo durante una hora rebaja ese cobro todo el año sin tocar el resto del día. "
            f"Además, el pico más alto de cada mes (hasta {sp(max(hfp), 1)} kW, {sp(max(hfp) / contract * 100)} % del límite contratado) coincidió con el arranque de los chillers."
        ),
        "category": "demanda",
        "equipmentIds": ["chiller-1", "chiller-2", "ahu-1", "ahu-2", "tg-tr1"],
        "savings": {"annualPEN": pen, "peakKwReduction": red["base"]},
        "effort": "medio",
        "investmentPEN": inv,
        "paybackMonths": round(((inv["low"] + inv["high"]) / 2) / (pen["base"] / 12.0), 1) if pen["base"] else None,
        "confidence": "media",
        "evidence": [
            {"label": "Potencia facturada por mes (kW, a las 18:45–19:00)", "value": " · ".join(f"{MES[MONTHS[i]][:3]} {sp(v)}" for i, v in enumerate(coinc))},
            {"label": "Costo de cada kW facturado", "value": f"S/ {sp(p.kw_price, 1)} al mes (peaje principal + potencia) · +S/ {sp(p.vad_pen_kw[-1], 1)} de distribución"},
            {"label": "Qué se mide a las 18:30–19:30", "value": f"aire {sp(comp['tg-tr2'])} kW · luces {sp(comp['tg-tr1'])} kW · emergencia {sp(comp['tge'])} kW (≈ {sp(measured)} kW medidos; el recibo marca ~{sp(np.mean(coinc))} kW)"},
            {"label": "Demanda máxima fuera de hora punta por mes (kW)", "value": " · ".join(f"{MES[MONTHS[i]][:3]} {sp(v)}" for i, v in enumerate(hfp))},
            {"label": f"Uso del límite contratado ({sp(contract)} kW)", "value": f"hasta {sp(max(hfp) / contract * 100, 1)} %"},
            {"label": "Chillers en el pico más alto de cada mes", "value": f"{sp(min(ratio))}–{sp(max(ratio))} kW entre los dos, frente a {sp(steady)} kW en régimen normal (todos coinciden con un arranque)"},
        ],
        "actions": [
            "Programar en el sistema de aire una «ventana de ahorro» de 18:30 a 19:30: subir 1 °C la consigna o apagar una unidad de aire (≈ 15 kW) durante esa hora.",
            "Bajar 5–10 % la iluminación decorativa o de vitrinas en esa misma hora (≈ 10 kW).",
            f"No arrancar nunca los dos chillers a la vez: dejar 15–20 minutos entre uno y otro (evita los picos que rozan el límite contratado de {sp(contract)} kW).",
            "Revisar en el siguiente recibo que la potencia facturada baje; la hora exacta puede variar entre 18:45 y 19:00.",
        ],
        "assumptions": [
            "Se asume que la potencia se mide siempre entre 18:30 y 19:30; en los 6 recibos fue a las 18:45 o 19:00.",
            "No sabemos cuánto confort se pierde al bajar el aire una hora; por eso la confianza es media. La energía ahorrada en esa hora (≈ 9 MWh/año) no se cuenta (conservador).",
            f"Precio por kW: S/ {sp(p.kw_price, 1)} (caso bajo y base) o S/ {sp(p.kw_price_with_vad, 1)} si también baja el cargo de distribución (caso alto). El cargo de distribución no siguió al pico mensual, por eso solo cuenta en el caso alto.",
            f"Reducción asumida: {red['low']} / {red['base']} / {red['high']} kW (≈ {sp(red['base'] / measured * 100)} % de lo medido a esa hora).",
        ],
        "chart": chart,
        "calc": {
            "formula": "ahorro_S/año = kW_reducidos × precio_por_kW (S/ por kW-mes) × 12",
            "inputs": {"kW_low/base/high": f"{red['low']}/{red['base']}/{red['high']}", "precio_kW_mes_S/": round(p.kw_price, 2), "precio_kW_mes_con_VAD_S/": round(p.kw_price_with_vad, 2)},
        },
    }


# ───────────────────────── F5: energía reactiva ─────────────────────────

def f_reactive(f: Facts, p: Prices, bills: list[dict]) -> dict:
    ex_kvarh = [b["reactiveExcessKvarh"] for b in bills]
    ex_pen = [b["reactiveExcessPEN"] for b in bills]
    annual = sum(ex_pen) * 12.0 / len(bills)
    frac = {"low": 0.70, "base": 0.90, "high": 1.00}
    pen = rng(*[annual * frac[k] for k in ("low", "base", "high")])
    kvar = f.ds.kvar
    daytime = IS_WEEKDAY & (HOUR >= 11) & (HOUR < 20)
    hv = ["chiller-1", "chiller-2", "pump-primary", "pump-secondary", "ahu-1", "ahu-2", "ventilation", "hvac-sub"]
    sum_children = float(np.nanmean(sum(np.nan_to_num(kvar[i]) for i in hv)[daytime]))
    tr2 = float(np.nanmean(kvar["tg-tr2"][daytime]))
    comp = sum_children - tr2
    # factor de potencia de los chillers en marcha
    pf = {}
    for i in ["chiller-1", "chiller-2", "ahu-1", "ahu-2"]:
        k, q = f.filled(i), np.nan_to_num(kvar[i])
        run = k > 0.4 * np.nanpercentile(k, 95)
        pf[i] = float(np.sum(k[run]) / np.sqrt(np.sum(k[run]) ** 2 + np.sum(q[run]) ** 2))
    vm_kvar = float(np.nanmean(kvar["ventilation"]))
    vm_kw = float(np.nanmean(f.ds.kw["ventilation"]))
    # reactiva medida por tablero (kvar medio × horas)
    share_tr2 = float(np.nansum(kvar["tg-tr2"]) / (np.nansum(kvar["tg-tr2"]) + np.nansum(np.clip(kvar["tge"], 0, None))))
    # perfil: kvar del sitio vs límite sin cobro (30 % de los kW)
    q_site = sum(np.nan_to_num(kvar[i]) for i in ["tg-tr1", "tg-tr2", "tge"])
    k_site = sum(f.heads_filled.values())
    now = np.array([max(q_site[IS_WEEKDAY & (HOUR == h)].mean(), 0.0) for h in range(24)])     # solo inductiva (la capacitiva no se cobra)
    allowed = np.array([0.3 * k_site[IS_WEEKDAY & (HOUR == h)].mean() for h in range(24)])
    prop = np.minimum(now, allowed)
    chart = {"type": "hourly-profile", "yLabel": "kvar inductivos (energía que no trabaja)", "highlightHours": [10, 21],
             "series": [{"label": "Hoy", "values": series24(now), "kind": "now"}, {"label": "Límite sin recargo", "values": series24(prop), "kind": "target"}]}
    inv = {"low": 3000, "high": 20000}
    pay = round(((inv["low"] + inv["high"]) / 2) / (pen["base"] / 12.0), 1) if pen["base"] else None
    return {
        "id": "reactive-charge",
        "title": "Cargo mensual evitable por mala eficiencia eléctrica",
        "headline": f"Podría ahorrar unos {soles(pen['base'])} al año",
        "explanation": (
            f"Los motores grandes, sobre todo los chillers, usan parte de la electricidad solo para magnetizarse y no para trabajar. Si pasa de cierto límite, la empresa eléctrica cobra un recargo: "
            f"la tienda lo paga todos los meses (entre S/ {sp(min(ex_pen))} y S/ {sp(max(ex_pen))}). El plano del unifilar muestra bancos de condensadores (los equipos que corrigen esto), "
            f"pero los datos indican que hoy compensan solo una fracción de lo necesario en horas de tienda."
        ),
        "category": "tarifa",
        "equipmentIds": ["tg-tr2", "chiller-1", "chiller-2", "ahu-1", "ahu-2", "ventilation"],
        "savings": {"annualPEN": pen},
        "effort": "medio",
        "investmentPEN": inv,
        "paybackMonths": pay,
        "confidence": "alta",
        "evidence": [
            {"label": "Recargo mensual por esta energía (sin IGV)", "value": " · ".join(f"{MES[MONTHS[i]][:3]} {sol_ex(v)}" for i, v in enumerate(ex_pen))},
            {"label": "Exceso mensual facturado (kVArh)", "value": f"{sp(min(ex_kvarh))}–{sp(max(ex_kvarh))}"},
            {"label": "Origen según los medidores", "value": f"el tablero del aire acondicionado aporta {sp(share_tr2 * 100)} % de esa energía"},
            {"label": "Eficiencia eléctrica de los equipos en marcha", "value": f"Chiller 1 {sp(pf['chiller-1'], 2)} · Chiller 2 {sp(pf['chiller-2'], 2)} · UMA 1 {sp(pf['ahu-1'], 2)} · UMA 2 {sp(pf['ahu-2'], 2)} (ideal ≥ 0,96)"},
            {"label": "Ventilación mecánica", "value": f"{sp(vm_kvar, 0)} kvar casi constantes con solo {sp(vm_kw, 1)} kW de consumo"},
            {"label": "Compensación actual estimada", "value": f"≈ {sp(comp, 0)} kvar (suma de equipos {sp(sum_children, 0)} − tablero {sp(tr2, 0)}); el plano rotula un banco de 220,8 kvar a 460 V"},
        ],
        "actions": [
            "Pedir a mantenimiento revisar el banco de condensadores existente (regulador, fusibles y escalones): hoy parece trabajar con una fracción de su capacidad.",
            "Si el banco está sano y aún falta compensación, cotizar un banco automático de 60–100 kvar para el tablero del aire acondicionado.",
            "Verificar en los dos siguientes recibos que el cargo «exceso de energía reactiva» baje a cero.",
        ],
        "assumptions": [
            f"Se anualiza el promedio de los 6 recibos (S/ {sp(annual / 12)} al mes) y se supone eliminar {int(frac['low'] * 100)}–{int(frac['high'] * 100)} % del recargo.",
            f"Inversión referencial: S/ {sp(inv['low'])} (reparar o regular el banco existente) a S/ {sp(inv['high'])} (banco nuevo instalado); falta cotizar.",
            "La reactiva medida cuadra con el recibo (medido − 30 % de la energía activa ≈ 80 % de lo facturado); el resto sería carga no medida.",
            "La compensación actual se infiere de la diferencia entre la suma de los equipos y el tablero; es una interpretación, no una medición directa del banco.",
        ],
        "chart": chart,
        "calc": {
            "formula": "ahorro_S/año = (recargo_reactiva_S/ de los 6 recibos / 6) × 12 × fracción_eliminada",
            "inputs": {"recargo_mensual_prom_S/": round(annual / 12, 1), "fraccion_low/base/high": f"{frac['low']}/{frac['base']}/{frac['high']}",
                       "kvar_compensados_dia": round(comp, 1)},
        },
    }


# ───────────────────────── F6: salto del precio de la energía ─────────────────────────

def f_price_spike(f: Facts, p: Prices, bills: list[dict]) -> dict:
    e = p.energy_usd_mwh
    pre = float(np.mean(e[:3]))
    recent = float(np.mean(e[3:]))
    brg_year = float(np.mean(p.brg_mwh)) * 12
    per_usd = brg_year * p.fx                                   # S/ por cada US$ 1/MWh de baja, al año
    cut = {"low": 0.0, "base": 0.0, "high": 0.10 * recent}      # el caso base no se cuenta: depende de una negociación
    pen = {"low": 0, "base": 0, "high": r100(cut["high"] * per_usd)}
    tot_usd = [b["totalUSD"] for b in bills]
    extra = sum((e[i] - pre) * p.brg_mwh[i] * p.fx * 1.0 for i in (3, 4, 5)) * 1000 / 1000   # S/ (MWh × US$/MWh × FX)
    share = [next(l for l in b["lines"] if l["concept"] == "Subtotal energía")["amount"] * p.fx / b["totalAllInExIgvPEN"] * 100 for b in bills]
    ad6 = [l for b in bills for l in b["lines"] if l["concept"] == "Peaje secundario AD6-MT"]
    inv = None
    return {
        "id": "energy-price-spike",
        "title": "Desde julio la energía cuesta casi el triple",
        "headline": f"Cada US$ 1 menos por MWh ahorraría unos {soles(per_usd)} al año",
        "explanation": (
            f"En abril–junio la energía se pagó a unos US$ {sp(pre)} por MWh; en julio subió a {sp(e[3])}, en agosto a {sp(e[4])} y en setiembre a {sp(e[5])}. "
            f"Por eso el recibo en dólares de setiembre fue {sp(tot_usd[5] / tot_usd[0], 1)} veces el de abril, aunque se consumió menos ({sp(p.brg_mwh[5], 0)} MWh frente a {sp(p.brg_mwh[0], 0)} MWh). "
            f"Es la mayor palanca de costo de la tienda, pero depende del contrato con el proveedor, no de cómo opera la tienda."
        ),
        "category": "tarifa",
        "equipmentIds": ["grid"],
        "savings": {"annualPEN": pen},
        "effort": "medio",
        "paybackMonths": None,
        "confidence": "baja",
        "evidence": [
            {"label": "Precio de la energía (US$/MWh) por mes", "value": " · ".join(f"{MES[MONTHS[i]][:3]} {sp(v, 2)}" for i, v in enumerate(e))},
            {"label": "Total del recibo en US$ por mes", "value": " · ".join(f"{MES[MONTHS[i]][:3]} {sp(v)}" for i, v in enumerate(tot_usd))},
            {"label": "Peso de la energía en el recibo (sin IGV)", "value": f"{sp(share[0])} % en abril → {sp(share[5])} % en setiembre"},
            {"label": "Sobrecosto jul–set frente al precio de abr–jun (sin IGV)", "value": soles(extra)},
            {"label": "Energía consumida (MWh)", "value": " · ".join(f"{MES[MONTHS[i]][:3]} {sp(v, 0)}" for i, v in enumerate(p.brg_mwh))},
            {"label": "Otros cargos por kWh que también subieron", "value": f"peaje secundario AD6-MT de {sp(ad6[0]['unitPrice'], 2)} a {sp(ad6[-1]['unitPrice'], 2)} céntimos/kWh"},
        ],
        "actions": [
            "Pedir al proveedor, por escrito, por qué subió el precio de la energía desde julio y a qué índice o fórmula está atado el contrato.",
            "Cotizar con otros 2–3 generadores o comercializadores (un cliente libre puede negociar).",
            "Pedir fijar o poner un tope al precio por 12 meses y revisar la cláusula de indexación antes de renovar.",
        ],
        "assumptions": [
            "NO se suma al ahorro total: depende de una negociación con el proveedor y no de acciones de la tienda; el caso base se deja en 0.",
            f"Caso alto: una baja de 10 % del precio promedio de julio–setiembre (US$ {sp(recent)} por MWh), con {sp(brg_year, 0)} MWh al año y tipo de cambio S/ {sp(p.fx, 2)} por US$.",
            "No conocemos el contrato: si el precio está atado al mercado, el margen de negociación puede ser menor.",
            "El tipo de cambio no figura en los recibos; se usó un valor de referencia (ver metodología).",
        ],
        "calc": {
            "formula": "ahorro_S/año = baja_precio (US$/MWh) × energía_anual (MWh) × tipo_de_cambio",
            "inputs": {"precio_abr-jun_US$/MWh": round(pre, 2), "precio_jul-set_US$/MWh": round(recent, 2), "energia_anual_MWh": round(brg_year, 1),
                       "S/_por_cada_US$1_MWh": round(per_usd), "fx": p.fx},
        },
    }


# ───────────────────────── F7: cobertura de la medición ─────────────────────────

def f_coverage(f: Facts, p: Prices, bills: list[dict]) -> dict:
    meas = f.total_measured_kwh_by_month()
    brg = np.array(p.brg_mwh) * 1000
    cov = meas / brg
    gap_mwh = float((brg - meas).sum() / 1000)
    gap_pen = float((brg - meas).sum() * p.avg_all_in_pen_kwh * 2)         # 6 meses → año
    tge_kwh = f.filled("tge").sum()
    fe_kwh = f.filled("td-fe").sum()
    heads = f.M["tg-tr2"] + f.M["tg-tr1"] + f.M["tge"]
    h15 = np.array([[np.nanmean(heads[d, k * 15:(k + 1) * 15]) if (~np.isnan(heads[d, k * 15:(k + 1) * 15])).sum() >= 8 else np.nan for k in range(96)] for d in range(DAYS)])
    peak_ratio = []
    for m, b in enumerate(bills):
        meas_pk = float(np.nanmax(h15[DAY_MONTH == m]))
        peak_ratio.append(max(b["maxDemandHpKw"], b["maxDemandHfpKw"]) / meas_pk)
    sc = f.light_scale()
    return {
        "id": "coverage-gap",
        "title": "No medimos el 18 % de la energía",
        "headline": f"Faltan explicar unos {sp(gap_mwh, 0)} MWh que sí se pagan",
        "explanation": (
            f"Los medidores instalados explican {sp(cov.mean() * 100)} % de la energía del recibo; el resto ({sp((1 - cov.mean()) * 100)} %) serían pérdidas de los transformadores y cargas sin medidor. "
            f"En plata, es la parte del recibo (unos {soles(gap_pen)} al año) de la que no sabemos nada. "
            f"Medir mejor permitiría encontrar más ahorros."
        ),
        "category": "datos",
        "equipmentIds": ["tge", "td-fe", "tr-1", "tr-2"],
        "savings": {"annualPEN": {"low": 0, "base": 0, "high": 0}},
        "effort": "medio",
        "paybackMonths": None,
        "confidence": "alta",
        "evidence": [
            {"label": "Energía medida frente a la facturada por mes", "value": " · ".join(f"{MES[MONTHS[i]][:3]} {sp(c * 100)} %" for i, c in enumerate(cov))},
            {"label": "Energía facturada sin medir (6 meses)", "value": f"{sp(gap_mwh, 0)} MWh ≈ {soles(gap_mwh * 1000 * p.avg_all_in_pen_kwh)} (sin IGV)"},
            {"label": "Tablero de emergencia (TGE) desglosado", "value": f"solo {sp(fe_kwh / tge_kwh * 100)} % de su energía tiene medidor propio (TD-FE)"},
            {"label": "Potencia máxima del recibo frente a lo medido", "value": f"el recibo marca {sp((min(peak_ratio) - 1) * 100)}–{sp((max(peak_ratio) - 1) * 100)} % más que la suma de las cabeceras medidas"},
            {"label": "Sub-medidores de iluminación", "value": f"leen {sp((1 / sc - 1) * 100)} % más que el tablero general TG-TR1"},
        ],
        "actions": [
            "Instalar un medidor en el secundario de cada transformador (TR-1 y TR-2) para separar pérdidas de cargas sin medir.",
            "Medir por separado los circuitos del tablero de emergencia (TGE): hoy 4 de cada 5 kWh de ese tablero no tienen detalle.",
            "Agregar sensores de temperatura (exterior y de los pisos) y de agua helada para poder evaluar el confort cuando se ajusten los horarios.",
        ],
        "assumptions": [
            "Parte de la brecha son pérdidas normales de los transformadores (≈ 1–3 %); no se puede separar con los datos actuales.",
            "El valor en soles usa el costo medio todo incluido (sin IGV) y es solo una escala de magnitud, no un ahorro.",
        ],
        "calc": {
            "formula": "cobertura = Σ energía de cabeceras (TG-TR1 + TG-TR2 + TGE) / energía facturada en la barra (BRG)",
            "inputs": {"cobertura_prom_%": round(float(cov.mean() * 100), 1), "brecha_MWh": round(gap_mwh, 1)},
        },
    }


def build_findings(f: Facts, p: Prices, bills: list[dict]) -> list[dict]:
    fs = [f_early_start(f, p), f_late_stop(f, p), f_night_lights(f, p), f_peak_demand(f, p, bills), f_reactive(f, p, bills),
          f_price_spike(f, p, bills), f_coverage(f, p, bills)]
    fs.sort(key=lambda x: (-x["savings"]["annualPEN"]["base"], -x["savings"]["annualPEN"]["high"]))
    for i, x in enumerate(fs):
        x["rank"] = i + 1
    return fs
