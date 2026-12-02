"""Precios derivados de las líneas de los recibos (todo SIN IGV; el IGV se recupera como crédito fiscal)."""
from __future__ import annotations

from dataclasses import asdict, dataclass

import numpy as np

DAYS = 183
ANNUAL = 365.0 / DAYS             # factor para anualizar el periodo medido (abr–set); ver supuesto de estacionalidad


@dataclass
class Prices:
    fx: float
    months: list[str]
    energy_usd_mwh: list[float]           # precio de la energía (generación) por mes
    marginal_pen_kwh: list[float]         # S/ por kWh evitado, por mes
    kw_pen_month: list[float]             # S/ por kW de demanda facturable al mes (peaje principal + potencia), por mes
    vad_pen_kw: list[float]               # VAD horas punta S/ por kW
    brg_mwh: list[float]
    marginal_avg: float                   # promedio ponderado por energía (precio de referencia en los hallazgos)
    marginal_prespike: float              # promedio abr–jun (antes del salto de precio)
    marginal_recent: float                # promedio ponderado jul–set
    marginal_last: float                  # último mes (setiembre)
    kw_price: float                       # S/ por kW-mes (promedio 6 meses): peaje principal + potencia
    kw_price_with_vad: float
    avg_all_in_pen_kwh: float             # costo medio todo incluido sin IGV (total / energía BRG)
    avg_monthly_bill_ex_igv: float
    avg_monthly_bill_with_igv: float
    recent_monthly_bill_ex_igv: float     # jul–set
    reactive_price_pen_kvarh: float

    def to_dict(self):
        return asdict(self)


def _line(bill, concept):
    for l in bill["lines"]:
        if l["concept"] == concept:
            return l
    raise KeyError(concept)


def compute_prices(bills: list[dict], fx: float) -> Prices:
    months, e_usd, marg, kwp, vad, brg = [], [], [], [], [], []
    for b in bills:
        ad15 = _line(b, "Peaje secundario AD15-MT")["unitPrice"] / 100.0      # ctm S//kWh → S//kWh
        ad6 = _line(b, "Peaje secundario AD6-MT")["unitPrice"] / 100.0
        ler = _line(b, "LER (electrificación rural)")["unitPrice"] / 1000.0
        fise = _line(b, "FISE (inclusión social energética)")["unitPrice"] / 100.0
        gen = b["energyPriceUSDperMWh"] * fx / 1000.0
        months.append(b["month"])
        e_usd.append(b["energyPriceUSDperMWh"])
        marg.append(gen + ad15 + ad6 + ler + fise)
        kwp.append(_line(b, "Peaje principal (por kW)")["unitPrice"] + b["powerPriceUSDperKw"] * fx)
        vad.append(_line(b, "VAD en horas punta (distribución)")["unitPrice"])
        brg.append(b["energyBrgMWh"])
    brg_a = np.array(brg)
    marg_a = np.array(marg)
    w = lambda sel: float((marg_a[sel] * brg_a[sel]).sum() / brg_a[sel].sum())
    idx = np.arange(len(bills))
    ex = np.array([b["totalAllInExIgvPEN"] for b in bills])
    inc = np.array([b["totalAllInPEN"] for b in bills])
    react_price = float(np.mean([_line(b, "Exceso de energía reactiva inductiva")["unitPrice"] for b in bills])) / 100.0
    return Prices(
        fx=fx, months=months, energy_usd_mwh=e_usd, marginal_pen_kwh=[round(x, 5) for x in marg],
        kw_pen_month=[round(x, 3) for x in kwp], vad_pen_kw=vad, brg_mwh=brg,
        marginal_avg=w(idx >= 0), marginal_prespike=w(idx < 3), marginal_recent=w(idx >= 3), marginal_last=float(marg_a[-1]),
        kw_price=float(np.mean(kwp)), kw_price_with_vad=float(np.mean(kwp) + np.mean(vad)),
        avg_all_in_pen_kwh=float(ex.sum() / (brg_a.sum() * 1000.0)),
        avg_monthly_bill_ex_igv=float(ex.mean()), avg_monthly_bill_with_igv=float(inc.mean()),
        recent_monthly_bill_ex_igv=float(ex[3:].mean()), reactive_price_pen_kvarh=react_price,
    )
