"""Pruebas de SQLite con la muestra. Ejecución directa: python3 pipeline/tests/test_sqlite.py."""
from __future__ import annotations

import json
import os
import shutil
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

PIPELINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PIPELINE))
from export_sqlite import DATA_NAMES, SCHEMA_VERSION, export_sqlite

SAMPLE = PIPELINE.parent / "data" / "sample"
SCRATCH = Path(os.environ.get("VATIO_TEST_TMP", tempfile.gettempdir()))


class SqliteExportTest(unittest.TestCase):
    def setUp(self):
        SCRATCH.mkdir(parents=True, exist_ok=True)
        directory = tempfile.TemporaryDirectory(prefix="pipeline-sqlite-", dir=SCRATCH)
        self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name)

    def test_schema_counts_and_nulls(self):
        expected = {
            "equipment": 23, "topology_edges": 22, "hourly_readings": 18 * 4392,
            "monthly_kwh": 18 * 6, "bills": 6, "findings": 7, "documents": 10,
        }
        with closing(sqlite3.connect(export_sqlite(SAMPLE, self.directory / "sample.sqlite"))) as db:
            for table, count in expected.items():
                with self.subTest(table=table):
                    self.assertEqual(db.execute(f"SELECT COUNT(*) FROM {table}").fetchone(), (count,))
            self.assertEqual(db.execute("PRAGMA journal_mode").fetchone(), ("delete",))
            self.assertEqual(db.execute("PRAGMA user_version").fetchone(), (SCHEMA_VERSION,))
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
            self.assertEqual(db.execute("SELECT from_id FROM topology_edges WHERE to_id='tge' AND emergency=1").fetchall(),
                             [("tta-emergency",)])

            hourly = json.loads((SAMPLE / "hourly.json").read_text())
            missing = sum(row.count(None) for row in hourly["kw"].values())
            self.assertGreater(missing, 0)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM hourly_readings WHERE kw IS NULL").fetchone(), (missing,))
            self.assertEqual(db.execute("SELECT min(ts_lima), max(ts_lima) FROM hourly_readings").fetchone(),
                             ("2026-04-01T00:00:00", "2026-09-30T23:00:00"))
            bills = json.loads((SAMPLE / "bills.json").read_text())
            self.assertEqual(db.execute("SELECT COUNT(*) FROM bill_lines").fetchone(),
                             (sum(len(bill["lines"]) for bill in bills),))
            bill_columns = {column[1] for column in db.execute("PRAGMA table_info(bills)")}
            fields = {key for bill in bills for key, value in bill.items() if not isinstance(value, (dict, list))}
            self.assertLessEqual(fields, bill_columns)

    def test_exportacion_fallida_conserva_el_archivo_publicado(self):
        for name in DATA_NAMES:
            shutil.copyfile(SAMPLE / f"{name}.json", self.directory / f"{name}.json")
        out = export_sqlite(self.directory)
        before = out.read_bytes()
        path = self.directory / "monthly.json"
        monthly = json.loads(path.read_text())
        monthly["points"]["tg-tr1"]["kwh"].pop()
        path.write_text(json.dumps(monthly))
        with self.assertRaises(ValueError):
            export_sqlite(self.directory)
        self.assertEqual(out.read_bytes(), before)
        self.assertEqual(list(self.directory.glob(".*.tmp*")), [])


if __name__ == "__main__":
    unittest.main()
