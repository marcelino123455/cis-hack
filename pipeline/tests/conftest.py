"""Fixtures: el dataset real solo existe localmente (data/raw es confidencial); esos tests se omiten si falta."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

import core

ROOT = Path(__file__).resolve().parent.parent.parent
HAS_RAW = bool(list(core.RAW_DIR.glob("*.csv"))) and bool(list(core.RAW_DIR.glob("*.pdf")))
needs_raw = pytest.mark.skipif(not HAS_RAW, reason="data/raw no disponible (confidencial)")


@pytest.fixture(scope="session")
def catalog():
    return core.load_catalog()


@pytest.fixture(scope="session")
def ds(catalog):
    if not HAS_RAW:
        pytest.skip("data/raw no disponible")
    return core.load_dataset(catalog=catalog)


@pytest.fixture(scope="session")
def facts(ds):
    import analysis
    return analysis.Facts(ds)


@pytest.fixture(scope="session")
def bills():
    if not HAS_RAW:
        pytest.skip("data/raw no disponible")
    import bills as b
    return b.build_bills()


@pytest.fixture(scope="session")
def prices(bills):
    import prices as pr
    return pr.compute_prices(bills, 3.5)


@pytest.fixture(scope="session")
def findings(facts, prices, bills):
    import findings as fm
    return fm.build_findings(facts, prices, bills)


@pytest.fixture(scope="session")
def sample():
    d = ROOT / "data" / "sample"
    return {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in d.glob("*.json")}
