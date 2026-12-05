"""Punto de entrada del pipeline de Vatio.

    cd pipeline && uv run build.py                # data/processed/ (datos reales; gitignored)
    cd pipeline && uv run build.py --anonymize    # data/sample/ (anonimizado, apto para el repo MIT)
    cd pipeline && uv run build.py --phase A      # solo series (catalog, hourly, profiles, monthly, topology)

``summary.json`` se escribe al final de los JSON y de forma atómica; después se publica ``vatio.sqlite``.
"""
from __future__ import annotations

import argparse
import copy
import time

import analysis
import bills as billmod
import core
import export_series
from export_sqlite import export_sqlite
import findings as findmod
import prices as pricemod
import summary as summod
from findings import sp
from io_utils import write_json

ANON_SCALE = 0.87          # factor global fijo (magnitudes)
ANON_NOISE = 0.015         # ruido multiplicativo determinista (±1,5 % por punto y minuto)


def anonymize_catalog(catalog: dict) -> dict:
    c = copy.deepcopy(catalog)
    c["site"]["id"] = "demo"
    c["site"]["name"] = "Tienda Demo"
    c["site"]["contractedKw"] = round(c["site"]["contractedKw"] * ANON_SCALE)
    c["site"]["tariffNote"] = f"Cliente libre en media tensión; potencia contratada {c['site']['contractedKw']} kW en HP y HFP (datos de muestra)."
    return c


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--anonymize", action="store_true", help="escribe a data/sample/ con datos anonimizados")
    ap.add_argument("--phase", choices=["A", "B", "all"], default="all", help="A = solo series; all = todo (por defecto)")
    args = ap.parse_args()

    t0 = time.time()
    anon = args.anonymize
    out = core.ROOT / "data" / ("sample" if anon else "processed")
    catalog = core.load_catalog()
    ds = core.load_dataset(catalog=catalog, scale=ANON_SCALE if anon else 1.0, noise=ANON_NOISE if anon else 0.0)
    cat_out = anonymize_catalog(catalog) if anon else catalog
    print(f"CSV cargado en {time.time() - t0:.1f}s · {ds.quality['rowsClean']:,} filas limpias")

    # ── Fase A: series ──
    write_json(out / "catalog.json", cat_out, indent=2)
    write_json(out / "hourly.json", export_series.hourly_json(ds))
    write_json(out / "profiles.json", export_series.profiles_json(ds))
    write_json(out / "monthly.json", export_series.monthly_json(ds))
    write_json(out / "topology.json", export_series.topology_json(cat_out))
    print(f"Fase A lista ({time.time() - t0:.1f}s) → {out}")
    if args.phase == "A":
        return

    # ── Fase B: recibos y precios ──
    bills = billmod.build_bills(billmod.FX_PEN_PER_USD)
    if anon:
        bills = billmod.anonymize_bills(bills, ANON_SCALE)
    pr = pricemod.compute_prices(bills, billmod.FX_PEN_PER_USD)
    bills_out = [{**b, "notes": bill_notes(b, bills, pr)} for b in bills]
    write_json(out / "bills.json", bills_out)
    print(f"Fase B lista ({time.time() - t0:.1f}s)")

    # ── Fase C: hallazgos, calidad, meta y, al final, summary ──
    facts = analysis.Facts(ds)
    fs = findmod.build_findings(facts, pr, bills)
    cat_for_summary = cat_out
    quality = summod.build_quality(ds, facts, pr, bills, cat_for_summary)
    summary = summod.build_summary(cat_for_summary, facts, pr, bills, fs, anon)
    summary["dataQuality"] = summod.data_quality_notes(quality, facts, pr, bills, anon)
    meta = summod.build_meta(pr, anon, ds)
    write_json(out / "findings.json", fs)
    write_json(out / "quality.json", quality, indent=2)
    write_json(out / "meta.json", meta, indent=2)
    write_json(out / "summary.json", summary)        # Marcador de publicación de los JSON.
    export_sqlite(out)
    print(f"Fase C lista ({time.time() - t0:.1f}s) → {out}")
    print(f"  ahorro anual base S/ {summary['savings']['annualPEN']['base']:,} (rango {summary['savings']['annualPEN']['low']:,}–{summary['savings']['annualPEN']['high']:,}), {len(fs)} hallazgos")


def bill_notes(b: dict, all_bills: list[dict], pr) -> list[str]:
    notes = []
    i = [x["month"] for x in all_bills].index(b["month"])
    base = sum(pr.energy_usd_mwh[:3]) / 3
    if pr.energy_usd_mwh[i] > 1.5 * base:
        notes.append(
            f"Precio de la energía US$ {sp(pr.energy_usd_mwh[i], 2)}/MWh, {sp(pr.energy_usd_mwh[i] / base, 1)} veces el de abril–junio (US$ {sp(base, 2)}/MWh): "
            f"por eso el total en US$ de este mes ({sp(b['totalUSD'])}) es {sp(b['totalUSD'] / all_bills[0]['totalUSD'], 1)} veces el de abril aunque la energía consumida fue menor. "
            "No es un error de cantidades: sube el precio unitario de la energía desde julio.")
    if b["reactiveExcessKvarh"] > 0:
        notes.append(f"Recargo por energía reactiva inductiva: {sp(b['reactiveExcessKvarh'])} kVArh (S/ {sp(b['reactiveExcessPEN'], 2)} sin IGV).")
    use = max(b["maxDemandHpKw"], b["maxDemandHfpKw"]) / b["contractedKwHP"] * 100
    if use >= 95:
        notes.append(f"La demanda máxima llegó al {sp(use, 1)} % de la potencia contratada.")
    return notes


if __name__ == "__main__":
    main()
