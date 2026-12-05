"""Publica los datos de Vatio en SQLite, sin dependencias externas.

Desde la raíz: python3 pipeline/export_sqlite.py --dir data/sample
"""
from __future__ import annotations

import argparse
import json
import os
import sqlite3
import tempfile
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path

DATA_NAMES = ("catalog", "hourly", "profiles", "monthly", "bills", "findings", "summary", "topology")
SCHEMA_VERSION = 1
LIMA = timezone(timedelta(hours=-5))

# Nombres del recibo iguales a los del contrato JSON.
BILL_TEXT = ("month", "file", "priceUnit", "maxDemandHpAt", "maxDemandHfpAt", "coincidentDemandAt")
BILL_REAL = (
    "contractedKwHP", "contractedKwHFP", "maxDemandHpKw", "maxDemandHfpKw",
    "coincidentDemandKw", "energyBrgMWh", "energyHpMWh", "energyHfpMWh", "loadFactor",
    "reactiveExcessKvarh", "reactiveExcessPEN", "totalUSD", "totalPEN", "totalAllInPEN",
    "totalAllInExIgvPEN", "igvPEN", "fxPENperUSD", "energyPriceUSDperMWh",
    "powerPriceUSDperKw", "billedPowerKw",
)
BILL_COLUMNS = BILL_TEXT + BILL_REAL
BILL_SCHEMA = ", ".join(
    ["month TEXT PRIMARY KEY", *(f"{key} TEXT" for key in BILL_TEXT[1:]), *(f"{key} REAL" for key in BILL_REAL)]
)

SCHEMA = f"""
BEGIN IMMEDIATE;
PRAGMA user_version = {SCHEMA_VERSION};
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE documents (name TEXT PRIMARY KEY, json TEXT NOT NULL CHECK (json_valid(json)));
CREATE TABLE equipment (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, group_name TEXT NOT NULL,
    zone TEXT NOT NULL, parent_id TEXT REFERENCES equipment(id) DEFERRABLE INITIALLY DEFERRED,
    measured INTEGER NOT NULL CHECK (measured IN (0, 1)), floor INTEGER, rated_kva REAL, rated_kw REAL
);
CREATE TABLE topology_edges (
    from_id TEXT NOT NULL REFERENCES equipment(id), to_id TEXT NOT NULL REFERENCES equipment(id),
    emergency INTEGER NOT NULL CHECK (emergency IN (0, 1)), PRIMARY KEY (from_id, to_id)
);
CREATE TABLE hourly_readings (
    equipment_id TEXT NOT NULL REFERENCES equipment(id), hour_idx INTEGER NOT NULL,
    ts_lima TEXT NOT NULL, kw REAL, kvar REAL, PRIMARY KEY (equipment_id, hour_idx)
) WITHOUT ROWID;
CREATE INDEX readings_by_equipment_time ON hourly_readings(equipment_id, ts_lima);
CREATE TABLE monthly_kwh (
    equipment_id TEXT NOT NULL REFERENCES equipment(id), month TEXT NOT NULL, kwh REAL,
    peak_kw_15min REAL, hp_kwh REAL, hfp_kwh REAL, PRIMARY KEY (equipment_id, month)
) WITHOUT ROWID;
CREATE TABLE bills ({BILL_SCHEMA});
CREATE TABLE bill_lines (
    month TEXT NOT NULL REFERENCES bills(month), line_idx INTEGER NOT NULL,
    concept TEXT NOT NULL, quantity REAL, unit TEXT, unit_price REAL, price_unit TEXT,
    amount REAL NOT NULL, currency TEXT NOT NULL, PRIMARY KEY (month, line_idx)
);
CREATE TABLE findings (
    id TEXT PRIMARY KEY, rank INTEGER NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL,
    effort TEXT NOT NULL, confidence TEXT NOT NULL, annual_pen_low REAL, annual_pen_base REAL,
    annual_pen_high REAL, annual_kwh REAL, peak_kw_reduction REAL, evidence_json TEXT NOT NULL
);
"""


def compact(document) -> str:
    return json.dumps(document, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def hourly_rows(hourly: dict):
    start = datetime.fromisoformat(hourly["startISO"])
    if start.utcoffset() is None:
        raise ValueError("startISO debe indicar el desplazamiento horario.")
    start = start.astimezone(LIMA).replace(tzinfo=None)
    times = [(start + timedelta(hours=i)).isoformat(timespec="seconds") for i in range(hourly["hours"])]
    kvar = hourly.get("kvar", {})
    if any(len(series) != len(times) for series in (*hourly["kw"].values(), *kvar.values())):
        raise ValueError("La longitud de una serie horaria difiere de hourly.hours.")
    missing = [None] * len(times)
    for equipment_id in dict.fromkeys([*hourly["kw"], *kvar]):
        values = zip(times, hourly["kw"].get(equipment_id, missing), kvar.get(equipment_id, missing), strict=True)
        for hour_idx, (ts, kw, reactive) in enumerate(values):
            yield equipment_id, hour_idx, ts, kw, reactive


def populate(db: sqlite3.Connection, docs: dict) -> None:
    # Los documentos preservan valores, claves opcionales y orden de las series.
    # Las tablas relacionales se generan en la misma transacción.
    db.executemany("INSERT INTO documents VALUES (?, ?)", ((name, compact(doc)) for name, doc in docs.items()))
    hourly = docs["hourly"]
    db.executemany("INSERT INTO meta VALUES (?, ?)", [
        ("schema_version", str(SCHEMA_VERSION)),
        ("start_iso", hourly["startISO"]),
        ("hours", str(hourly["hours"])),
    ])
    equipment = docs["catalog"]["equipment"]
    db.executemany("INSERT INTO equipment VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", (
        (e["id"], e["name"], e["kind"], e["group"], e["zone"], e["parentId"], e["measured"],
         e.get("floor"), e.get("ratedKva"), e.get("ratedKw"))
        for e in equipment
    ))
    generators = {e["id"] for e in equipment if e["kind"] == "generator"}
    backup_sources = generators | {
        e["id"] for e in equipment if e["kind"] == "transfer" and e["parentId"] in generators
    }
    db.executemany("INSERT INTO topology_edges VALUES (?, ?, ?)", (
        (edge["from"], edge["to"], edge.get("emergency", edge["from"] in backup_sources))
        for edge in docs["topology"]["edges"]
    ))
    db.executemany("INSERT INTO hourly_readings VALUES (?, ?, ?, ?, ?)", hourly_rows(hourly))
    monthly = docs["monthly"]
    db.executemany("INSERT INTO monthly_kwh VALUES (?, ?, ?, ?, ?, ?)", (
        (equipment_id, *values)
        for equipment_id, p in monthly["points"].items()
        for values in zip(monthly["months"], p["kwh"], p["peakKw"], p["hpKwh"], p["hfpKwh"], strict=True)
    ))

    bills = docs["bills"]
    placeholders = ", ".join("?" for _ in BILL_COLUMNS)
    db.executemany(f"INSERT INTO bills ({', '.join(BILL_COLUMNS)}) VALUES ({placeholders})", (
        tuple(bill.get(key) for key in BILL_COLUMNS) for bill in bills
    ))
    db.executemany("INSERT INTO bill_lines VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", (
        (bill["month"], i, line["concept"], line.get("quantity"), line.get("unit"), line.get("unitPrice"),
         line.get("priceUnit"), line["amount"], line["currency"])
        for bill in bills
        for i, line in enumerate(bill["lines"])
    ))
    db.executemany("INSERT INTO findings VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", (
        (f["id"], f["rank"], f["title"], f["category"], f["effort"], f["confidence"],
         *(f["savings"]["annualPEN"][key] for key in ("low", "base", "high")),
         f["savings"].get("annualKwh"), f["savings"].get("peakKwReduction"), compact(f["evidence"]))
        for f in docs["findings"]
    ))


def export_sqlite(directory: Path, out: Path | None = None) -> Path:
    out = directory / "vatio.sqlite" if out is None else out
    docs = {}
    for name in (*DATA_NAMES, "quality", "meta"):
        path = directory / f"{name}.json"
        if name in DATA_NAMES or path.is_file():
            docs[name] = json.loads(path.read_text(encoding="utf-8"))

    fd, temporary = tempfile.mkstemp(prefix=f".{out.name}.", suffix=".tmp", dir=out.parent)
    os.close(fd)
    try:
        with closing(sqlite3.connect(temporary)) as db, db:
            db.execute("PRAGMA journal_mode = DELETE")
            db.execute("PRAGMA foreign_keys = ON")
            db.executescript(SCHEMA)
            populate(db, docs)
        os.chmod(temporary, 0o644)
        os.replace(temporary, out)
    finally:
        Path(temporary).unlink(missing_ok=True)
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", type=Path, required=True, help="Carpeta con los ocho JSON del dataset.")
    parser.add_argument("--out", type=Path, help="Ruta de destino (por defecto, vatio.sqlite dentro de --dir).")
    args = parser.parse_args()
    print(f"SQLite publicado en {export_sqlite(args.dir, args.out)}")


if __name__ == "__main__":
    main()
