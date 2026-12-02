"""Definición de horas punta (HP) / fuera de punta (HFP) validada contra los recibos.

Resultado del análisis (ver docs/08-datos-y-metodologia.md): la definición que mejor reproduce el reparto HP/HFP
facturado es **18:00–23:00, de lunes a sábado, excluyendo feriados nacionales** (domingos y feriados todo el día es HFP).
"""
from __future__ import annotations

import datetime as dt

import numpy as np

from core import DOW, HOUR, T

HP_START, HP_END = 18, 23            # [18, 23)
# Feriados nacionales de Perú entre abril y setiembre de 2026 (los domingos ya quedan fuera por el día de la semana).
HOLIDAYS = [
    dt.date(2026, 4, 2),    # Jueves Santo
    dt.date(2026, 4, 3),    # Viernes Santo
    dt.date(2026, 5, 1),    # Día del Trabajo
    dt.date(2026, 6, 7),    # Batalla de Arica y Día de la Bandera (domingo)
    dt.date(2026, 6, 29),   # San Pedro y San Pablo
    dt.date(2026, 7, 23),   # Día de la Fuerza Aérea del Perú
    dt.date(2026, 7, 28),   # Fiestas Patrias
    dt.date(2026, 7, 29),   # Fiestas Patrias
    dt.date(2026, 8, 6),    # Batalla de Junín
    dt.date(2026, 8, 30),   # Santa Rosa de Lima (domingo)
]
_HOL = set(HOLIDAYS)

IS_HOLIDAY = np.array([x.date() in _HOL for x in T])
HP_MASK = (HOUR >= HP_START) & (HOUR < HP_END) & (DOW < 6) & ~IS_HOLIDAY      # (N_HOURS,) bool
HFP_MASK = ~HP_MASK

HP_DEFINITION = "18:00–23:00 de lunes a sábado, excepto feriados nacionales (domingos y feriados todo el día es fuera de punta)"
