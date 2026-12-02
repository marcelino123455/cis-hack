"""Análisis derivados del dataset limpio: hechos medidos que respaldan los hallazgos, el resumen y la calidad."""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass, field

import numpy as np

from core import (DOW, HEADS, HOUR, HVAC_CHILDREN, IS_WEEKDAY, LIGHTS, MONTH, MONTHS, N_HOURS, START, Dataset,
                  fill_gaps_typical, minute_matrix, month_sums)
from tariff import HP_MASK

OPEN_H, CLOSE_H = 10, 22                      # horario de venta inferido de la curva de iluminación (ver store_hours)
DAYS = N_HOURS // 24
DATES = [START.date() + dt.timedelta(days=i) for i in range(DAYS)]
DAY_MONTH = np.array([MONTHS.index(d.strftime("%Y-%m")) for d in DATES])
DAY_DOW = np.array([d.weekday() for d in DATES])
LIGHT_SCALE_NOTE = "TG-TR1"


def hhmm(minute: float) -> str:
    m = int(round(minute))
    return f"{m // 60:02d}:{m % 60:02d}"


@dataclass
class Facts:
    ds: Dataset
    heads_filled: dict[str, np.ndarray] = field(default_factory=dict)
    M: dict[str, np.ndarray] = field(default_factory=dict)          # id -> (DAYS, 1440) kW minuto a minuto

    def __post_init__(self):
        for h in HEADS:
            self.heads_filled[h] = fill_gaps_typical(self.ds.kw[h])
        ids = ["tg-tr2", "chiller-1", "chiller-2", "ahu-1", "ahu-2", "pump-primary", "pump-secondary", "hvac-sub", "ventilation",
               "tge", "tg-tr1", "light-1", "light-2", "light-3", "light-4"]
        mat = minute_matrix(self.ds, ids).reshape(len(ids), DAYS, 1440)
        self.M = {i: mat[k] for k, i in enumerate(ids)}

    # ── energía y cobertura ──
    def filled(self, i: str) -> np.ndarray:
        return fill_gaps_typical(self.ds.kw[i])

    def total_measured_kwh_by_month(self) -> np.ndarray:
        return sum(month_sums(self.heads_filled[h]) for h in HEADS)

    def light_scale(self) -> float:
        """Los sub-medidores por pinza (TD-A1..A4) leen más que su tablero padre (TG-TR1). Factor para cuadrar con TG-TR1."""
        s = sum(self.filled(i).sum() for i in LIGHTS)
        return float(self.heads_filled["tg-tr1"].sum() / s)

    # ── horario de la tienda ──
    def store_hours(self) -> dict:
        L = sum(np.nan_to_num(self.M[i], nan=np.nan) for i in LIGHTS)          # (DAYS, 1440)
        prof = np.nanmean(L, axis=0)                                           # perfil medio por minuto del día
        base = float(np.nanmedian(prof[120:300]))                              # 02:00–05:00
        plateau = float(np.nanmedian(prof[11 * 60:21 * 60]))
        half = base + 0.5 * (plateau - base)
        idx_on = [m for m in range(8 * 60, 14 * 60) if prof[m] >= half]
        on = idx_on[0]
        idx_off = [m for m in range(18 * 60, 24 * 60) if prof[m] >= half]
        off = idx_off[-1]
        return {"onMinute": on, "offMinute": off, "baselineKw": base, "plateauKw": plateau, "openHour": round(on / 60), "closeHour": round(off / 60)}

    # ── HVAC: arranque / apagado ──
    def hvac_energy_before(self, cut_min: int, month_idx: list[int] | None = None) -> tuple[float, np.ndarray]:
        """Energía media diaria (kWh) del HVAC (TG-TR2) por encima de su base nocturna antes de `cut_min`; devuelve (media, serie diaria)."""
        x = self.M["tg-tr2"]
        night = np.nanmedian(x[:, 120:300], axis=1)                            # base 02–05 h por día (≈ stand-by)
        night = np.nan_to_num(night, nan=0.0)
        seg = x[:, :cut_min]
        valid = ~np.isnan(seg)
        frac = valid.mean(axis=1)
        mean_kw = np.nansum(seg, axis=1) / np.maximum(valid.sum(axis=1), 1)
        e = (mean_kw - night) * cut_min / 60.0
        e = np.where(frac >= 0.8, np.maximum(e, 0.0), np.nan)
        if month_idx is not None:
            e = e[np.isin(DAY_MONTH, month_idx)]
        return float(np.nanmean(e)), e

    def hvac_start_minutes(self) -> np.ndarray:
        x = self.M["tg-tr2"]
        out = np.full(DAYS, np.nan)
        for d in range(DAYS):
            idx = np.where(x[d] > 60)[0]
            if len(idx):
                out[d] = idx[0]
        return out

    def hvac_stop_minutes(self) -> np.ndarray:
        x = self.M["tg-tr2"]
        out = np.full(DAYS, np.nan)
        for d in range(DAYS):
            idx = np.where(x[d] > 60)[0]
            if len(idx):
                out[d] = idx[-1]
        return out

    def hvac_kw_between(self, a_min: int, b_min: int) -> np.ndarray:
        """kW medio diario del HVAC entre dos minutos del día (serie por día)."""
        return np.nanmean(self.M["tg-tr2"][:, a_min:b_min], axis=1)

    # ── perfiles horarios (24 valores) ──
    def hourly_profile(self, ids: list[str], months: list[int] | None = None, weekday: bool | None = None, scale: float = 1.0) -> np.ndarray:
        tot = sum(np.nan_to_num(self.filled(i)) for i in ids) * scale
        sel = np.ones(N_HOURS, bool)
        if months is not None:
            sel &= np.isin(MONTH, months)
        if weekday is True:
            sel &= IS_WEEKDAY
        elif weekday is False:
            sel &= ~IS_WEEKDAY
        return np.array([tot[sel & (HOUR == h)].mean() for h in range(24)])
