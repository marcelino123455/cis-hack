"""Verificación del dataset anonimizado que va al repo MIT (no requiere data/raw)."""
from __future__ import annotations

import re
from pathlib import Path

import pytest

SAMPLE = Path(__file__).resolve().parent.parent.parent / "data" / "sample"
# Patrón armado por partes para no dejar los identificadores del cliente en claro en el repositorio.
_TERMS = ["oech" + "sle", "tiendas " + "peruanas", "2624" + "580", "chava" + "rr", "kall" + "pa", "salav" + "erry", "rub[eé]n " + "rosas"]
FORBIDDEN = re.compile("|".join(_TERMS), re.I)


@pytest.mark.skipif(not (SAMPLE / "summary.json").exists(), reason="sin data/sample")
def test_no_confidential_strings():
    for p in SAMPLE.glob("*.json"):
        assert not FORBIDDEN.search(p.read_text(encoding="utf-8")), p.name


@pytest.mark.skipif(not (SAMPLE / "summary.json").exists(), reason="sin data/sample")
def test_sample_is_labelled_and_complete(sample):
    assert sample["catalog"]["site"]["name"] == "Tienda Demo"
    assert "Datos de muestra anonimizados" in sample["summary"]["dataQuality"]
    for name in ("catalog", "hourly", "profiles", "monthly", "bills", "findings", "summary", "topology", "quality", "meta"):
        assert name in sample, name
    h = sample["hourly"]
    assert h["hours"] == 4392 and all(len(v) == 4392 for v in h["kw"].values())
    assert len(sample["bills"]) == 6 and len(sample["findings"]) >= 6
    eq = {e["id"] for e in sample["catalog"]["equipment"] if e["measured"]}
    assert set(h["kw"]) == eq and set(sample["profiles"]) == eq and set(sample["monthly"]["points"]) == eq
    for n in sample["topology"]["nodes"]:
        assert n["id"] and isinstance(n["level"], int)
    ids = {n["id"] for n in sample["topology"]["nodes"]}
    assert all(e["from"] in ids and e["to"] in ids for e in sample["topology"]["edges"])
