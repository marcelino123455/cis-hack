"""Carga y limpieza del CSV de medidores (DuckDB) y construcción de series horarias (numpy).

Convenciones
------------
* Todas las horas son hora de Lima (el CSV ya viene en hora local; no se convierte).
* Potencia en kW (los puntos con ``rawUnit == 'MW'`` se multiplican por 1000).
* Se promedian las claves (punto, minuto) duplicadas; no se inventan datos en huecos.
* Los negativos pequeños de ruido de medición (> -3 kW) se llevan a 0; el resto se descarta (NaN).
"""
from __future__ import annotations

import datetime as dt
import json
from dataclasses import dataclass
from pathlib import Path

import duckdb
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
CATALOG_PATH = ROOT / "shared" / "catalog.json"

START = dt.datetime(2026, 4, 1, 0, 0)
END = dt.datetime(2026, 10, 1, 0, 0)          # exclusivo
N_HOURS = int((END - START).total_seconds() // 3600)   # 4392
MONTHS = ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]
MIN_MINUTES_PER_HOUR = 30                      # < 50 % de los minutos => hora sin dato
NEG_TOLERANCE_KW = 3.0                         # negativos de ruido (kW)
OUTLIER_KW_BY_ID = {}                          # reservado; ver detect_outliers en quality

HEADS = ["tg-tr1", "tg-tr2", "tge"]            # cabeceras que suman la energía medida
HVAC_CHILDREN = ["chiller-1", "chiller-2", "pump-primary", "pump-secondary", "ahu-1", "ahu-2", "ventilation", "hvac-sub"]
LIGHTS = ["light-1", "light-2", "light-3", "light-4"]


def find_csv() -> Path:
    csvs = sorted(RAW_DIR.glob("*.csv"))
    if not csvs:
        raise FileNotFoundError(f"No hay CSV en {RAW_DIR}")
    return csvs[0]


def load_catalog() -> dict:
    return json.loads(CATALOG_PATH.read_text(encoding="utf-8"))


def measured_equipment(catalog: dict) -> list[dict]:
    return [e for e in catalog["equipment"] if e["measured"]]


@dataclass
class Dataset:
    """Series horarias limpias, alineadas a ``START`` + i horas."""
    ids: list[str]
    kw: dict[str, np.ndarray]                   # id -> (N_HOURS,) kW medio por hora (NaN = sin dato)
    kvar: dict[str, np.ndarray]                 # id -> (N_HOURS,) kvar medio por hora (solo puntos fiables)
    nmin: dict[str, np.ndarray]                 # id -> minutos con dato por hora
    quality: dict                               # métricas de limpieza (ver quality.json)
    con: duckdb.DuckDBPyConnection              # conexión con la tabla `minute` (minuto a minuto, kW)

    # ---- utilidades de fechas ----
    @staticmethod
    def hour_times() -> list[dt.datetime]:
        return [START + dt.timedelta(hours=i) for i in range(N_HOURS)]


def _meta_arrays():
    t = np.array([START + dt.timedelta(hours=i) for i in range(N_HOURS)])
    hour = np.array([x.hour for x in t])
    dow = np.array([x.weekday() for x in t])             # 0 = lunes
    month = np.array([MONTHS.index(x.strftime("%Y-%m")) for x in t])
    day = np.array([(x - START).days for x in t])
    return t, hour, dow, month, day


T, HOUR, DOW, MONTH, DAY = _meta_arrays()
IS_WEEKDAY = DOW < 5


def load_dataset(csv_path: Path | None = None, catalog: dict | None = None, scale: float = 1.0, noise: float = 0.0) -> Dataset:
    """``scale``/``noise``: solo para el modo anonimizado (factor global fijo y ruido multiplicativo determinista por punto y minuto)."""
    csv_path = csv_path or find_csv()
    catalog = catalog or load_catalog()
    eq = measured_equipment(catalog)
    con = duckdb.connect()
    con.execute(f"""
        create view raw as select * from read_csv('{csv_path.as_posix()}', header=true, all_varchar=true)
    """)
    # mapa punto CSV -> id y escala a kW
    con.execute("create table pmap(pt varchar, id varchar, scale double)")
    nz = f"(1.0 + {noise} * (cast(hash(m.id || r.Fecha || r.Hora) % 2001 as bigint) - 1000) / 1000.0)" if noise else "1.0"
    con.executemany("insert into pmap values (?,?,?)",
                    [(e["csvPoint"], e["id"], 1000.0 if e["rawUnit"] == "MW" else 1.0) for e in eq])
    # tabla minuto a minuto: dedupe por promedio; strip de nombres
    con.execute(f"""
        create table minute as
        select m.id,
               strptime(r.Fecha || ' ' || r.Hora, '%Y-%m-%d %H:%M') as ts,
               avg(try_cast(r."Potencia activa total" as double)) * any_value(m.scale) * {scale} * {nz} as kw,
               avg(try_cast(r."Potencia reactiva total" as double)) * any_value(case when m.scale = 1000 then 1.0 else 0.001 end) * {scale} * {nz} as kvar,
               avg(try_cast(r."Consumo de energía activa hacia adelante" as double)) * {scale} as e_kwh,
               avg(try_cast(r."Consumo de energía reactiva hacia adelante" as double)) * {scale} as r_kvarh,
               avg(try_cast(r."Voltaje entre RS" as double)) as v_rs,
               avg(try_cast(r."Voltaje entre ST" as double)) as v_st,
               avg(try_cast(r."Voltaje entre RT" as double)) as v_rt,
               avg(try_cast(r."Corriente de la fase R" as double)) as i_r,
               avg(try_cast(r."Corriente de la fase S" as double)) as i_s,
               avg(try_cast(r."Corriente de la fase T" as double)) as i_t,
               avg(try_cast(nullif(r."Distorsión armónica total en voltaje de la fase A", '') as double)) as thdv_a,
               avg(try_cast(nullif(r."Distorsión armónica total en voltaje de la fase B", '') as double)) as thdv_b,
               avg(try_cast(nullif(r."Distorsión armónica total en voltaje de la fase C", '') as double)) as thdv_c,
               avg(try_cast(nullif(r."Distorsión armónica total en corriente de la fase A", '') as double)) as thdi_a,
               avg(try_cast(nullif(r."Distorsión armónica total en corriente de la fase B", '') as double)) as thdi_b,
               avg(try_cast(nullif(r."Distorsión armónica total en corriente de la fase C", '') as double)) as thdi_c,
               count(*) as dup
        from raw r join pmap m on trim(r."Punto de Medicion") = m.pt
        group by m.id, r.Fecha, r.Hora
    """)
    stats = con.execute("""
        select (select count(*) from raw) rows_raw, (select count(*) from minute) rows_clean,
               (select sum(dup - 1) from minute where dup > 1) dup_removed,
               (select count(*) from minute where dup > 1) dup_keys
    """).fetchone()
    quality: dict = {
        "rowsRaw": stats[0], "rowsClean": stats[1], "duplicateKeys": stats[3], "duplicateRowsRemoved": stats[2],
    }

    # negativos (antes de limpiar)
    neg = con.execute("""
        select id, count(*) filter (where kw < 0) n_neg, min(kw) min_kw
        from minute group by id having count(*) filter (where kw < 0) > 0 order by id
    """).fetchall()
    quality["negativeReadings"] = {r[0]: {"count": r[1], "minKw": round(r[2], 3)} for r in neg}
    # limpieza: negativos > -tolerancia => 0, el resto => NULL
    con.execute(f"""
        update minute set kw = case when kw >= 0 then kw when kw >= -{NEG_TOLERANCE_KW} then 0 else null end
    """)

    hrs = con.execute(f"""
        select id, cast(date_diff('hour', timestamp '{START:%Y-%m-%d %H:%M:%S}', date_trunc('hour', ts)) as integer) h,
               avg(kw) kw, avg(kvar) kvar, count(kw) n
        from minute group by 1, 2 order by 1, 2
    """).fetchnumpy()
    ids = [e["id"] for e in eq]
    kw = {i: np.full(N_HOURS, np.nan) for i in ids}
    kvar = {i: np.full(N_HOURS, np.nan) for i in ids}
    nmin = {i: np.zeros(N_HOURS, dtype=int) for i in ids}
    for iid, h, k, kv, n in zip(hrs["id"], hrs["h"], hrs["kw"], hrs["kvar"], hrs["n"]):
        if 0 <= h < N_HOURS:
            nmin[iid][h] = n
            if n >= MIN_MINUTES_PER_HOUR:
                kw[iid][h] = k
                kvar[iid][h] = kv
    # kvar solo para puntos con medición fiable (los sub-medidores por pinza reportan reactiva incoherente)
    for e in eq:
        if e["rawUnit"] == "kW":
            kvar[e["id"]][:] = np.nan
    return Dataset(ids=ids, kw=kw, kvar=kvar, nmin=nmin, quality=quality, con=con)


# ───────────────────────── Utilidades de series ─────────────────────────

def fill_gaps_typical(x: np.ndarray) -> np.ndarray:
    """Rellena NaN con el promedio del mismo mes, tipo de día (L–V / S–D) y hora. SOLO para totales de energía/costo,
    nunca para las series publicadas (que conservan los huecos como null)."""
    y = x.copy()
    bad = np.isnan(y)
    if not bad.any():
        return y
    for m in range(len(MONTHS)):
        for wd in (True, False):
            for h in range(24):
                sel = (MONTH == m) & (IS_WEEKDAY == wd) & (HOUR == h)
                vals = x[sel]
                good = vals[~np.isnan(vals)]
                if len(good) == 0:
                    continue
                y[sel & bad] = good.mean()
    return y


def month_sums(x: np.ndarray) -> np.ndarray:
    """Suma por mes de una serie horaria en kW => kWh (cada hora = 1 h)."""
    return np.array([np.nansum(x[MONTH == m]) for m in range(len(MONTHS))])


def month_hours_mask(m: int) -> np.ndarray:
    return MONTH == m


def minute_matrix(ds: Dataset, ids: list[str], col: str = "kw") -> np.ndarray:
    """Matriz (len(ids), N_HOURS*60) de lecturas minuto a minuto (NaN = sin dato) para análisis finos."""
    out = np.full((len(ids), N_HOURS * 60), np.nan)
    rows = ds.con.execute(f"""
        select id, cast(date_diff('minute', timestamp '{START:%Y-%m-%d %H:%M:%S}', ts) as integer) m, {col} from minute
        where id in ({",".join("'" + i + "'" for i in ids)}) and {col} is not null
    """).fetchnumpy()
    idx = {i: k for k, i in enumerate(ids)}
    k = np.array([idx[i] for i in rows["id"]])
    m = rows["m"]
    ok = (m >= 0) & (m < N_HOURS * 60)
    out[k[ok], m[ok]] = rows[col][ok]
    return out
