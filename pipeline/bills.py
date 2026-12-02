"""Parseo de los recibos de luz (PDF → texto con `pdftotext -layout` → Bill)."""
from __future__ import annotations

import datetime as dt
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

from core import RAW_DIR

FX_PEN_PER_USD = 3.50          # el recibo no trae tipo de cambio: supuesto documentado (ver docs/08 y meta.json)
IGV = 0.18

MONTH_NAMES = {"enero": 1, "febrero": 2, "marzo": 3, "abril": 4, "mayo": 5, "junio": 6, "julio": 7, "agosto": 8,
               "setiembre": 9, "septiembre": 9, "octubre": 10, "noviembre": 11, "diciembre": 12}


def num(s: str | None) -> float | None:
    if s is None:
        return None
    s = s.strip().replace(",", "")
    try:
        return float(s)
    except ValueError:
        return None


def pdf_text(path: Path) -> str:
    return subprocess.run(["pdftotext", "-layout", str(path), "-"], check=True, capture_output=True, text=True).stdout


def list_pdfs() -> list[Path]:
    return sorted(RAW_DIR.glob("*.pdf"))


@dataclass
class Row:
    concept: str
    tokens: list[str]


def _rows(text: str) -> list[Row]:
    rows = []
    for line in text.splitlines():
        if not line.strip():
            continue
        toks = [t for t in re.split(r"\s{2,}", line.strip()) if t]
        if not toks:
            continue
        # ruido de anotaciones marginales ("#", "6") pegado al primer concepto
        if len(toks) > 1 and re.fullmatch(r"[#\d]", toks[0]) and re.match(r"[A-Za-zÁÉÍÓÚ]", toks[1]):
            toks = toks[1:]
        rows.append(Row(toks[0], toks[1:]))
    return rows


def _std_line(r: Row, currency: str):
    """Línea estándar: [cantidad] unidad precio unidad_precio monto."""
    t = r.tokens
    if len(t) >= 5 and num(t[0]) is not None:
        q, unit, price, amount = num(t[0]), t[1], num(t[2]), num(t[4])
        punit = t[3]
    elif len(t) == 4:                       # sin cantidad (p. ej. CPSEE)
        q, unit, price, amount, punit = None, t[0], num(t[1]), num(t[3]), t[2]
    else:
        return None
    if amount is None:
        return None
    d = {"concept": r.concept, "amount": amount, "currency": currency}
    if q is not None:
        d["quantity"] = q
    if unit and unit != "-":
        d["unit"] = unit
    if price is not None:
        d["unitPrice"] = price
    if punit and punit != "-":
        d["priceUnit"] = punit
    return d


def parse_bill(path: Path) -> dict:
    text = pdf_text(path)
    rows = _rows(text)
    out: dict = {"lines": []}
    section = None
    notes: list[str] = []

    def find(prefix, nth=0):
        c = [r for r in rows if r.concept.startswith(prefix)]
        return c[nth] if len(c) > nth else None

    # mes
    m = re.search(r"Mes:\s*([A-Za-záéíóú]+)\s+(\d{4})", text)
    mon = MONTH_NAMES[m.group(1).lower()]
    out["month"] = f"{int(m.group(2))}-{mon:02d}"

    def dem(prefix):
        r = find(prefix)
        if not r:
            return None, None
        v = num(r.tokens[0])
        when = None
        if len(r.tokens) > 1:
            mm = re.match(r"(\d{1,2})/(\d{2})/(\d{4})\s+(\d{1,2}):(\d{2})", r.tokens[1])
            if mm:
                when = dt.datetime(int(mm.group(3)), int(mm.group(2)), int(mm.group(1)), int(mm.group(4)), int(mm.group(5))).isoformat()
        return v, when

    out["contractedKwHP"] = num(find("Potencia Contratada en HP").tokens[0])
    out["contractedKwHFP"] = num(find("Potencia Contratada en HFP").tokens[0])
    out["maxDemandHpKw"], out["maxDemandHpAt"] = dem("Demanda Máxima en HP")
    out["maxDemandHfpKw"], out["maxDemandHfpAt"] = dem("Demanda Máxima en HFP")
    out["coincidentDemandKw"], out["coincidentDemandAt"] = dem("Demanda Mensual Coincidente")
    out["energyBrgMWh"] = num(find("Energía Activa - BRG").tokens[0])
    out["loadFactor"] = num(find("Factor de carga").tokens[0])

    # ── Energía y potencia (US$) ──
    def add(prefix, currency, concept=None, nth=0):
        r = find(prefix, nth)
        if r is None:
            return None
        d = _std_line(r, currency)
        if d:
            if concept:
                d["concept"] = concept
            out["lines"].append(d)
        return d

    hp = add("Horas Punta (HP)", "USD", "Energía en horas punta (HP)")
    hfp = add("Horas Fuera de Punta (HFP)", "USD", "Energía en horas fuera de punta (HFP)")
    add("Exceso en HP", "USD", "Exceso de energía en HP")
    add("Exceso en HFP", "USD", "Exceso de energía en HFP")
    sub_e = add("Sub Total Energía", "USD", "Subtotal energía")
    pot = add("Potencia HP", "USD", "Potencia en horas punta (generación)")
    add("Exceso de Potencia HP", "USD", "Exceso de potencia HP")
    add("Exceso de Potencia HFP", "USD", "Exceso de potencia HFP")
    sub_p = add("Sub Total Potencia", "USD", "Subtotal potencia")
    out["energyHpMWh"] = hp["quantity"]
    out["energyHfpMWh"] = hfp["quantity"]
    out["energyPriceUSDperMWh"] = hp["unitPrice"]
    out["powerPriceUSDperKw"] = pot["unitPrice"]
    out["billedPowerKw"] = pot["quantity"]

    def money(prefix, nth=0):
        r = find(prefix, nth)
        return num(r.tokens[-1]) if r else None

    out["subTotalUSD"] = money("Sub Total US$")
    out["igvUSD"] = money("IGV (18%) US$")
    out["totalUSDInvoice"] = money("Total US$")

    # ── Peajes y cargos regulados (S/) ──
    peajes = [("Peaje Principal", "Peaje principal (por kW)"),
              ("Peaje Secundario (AD15-MT)", "Peaje secundario AD15-MT"),
              ("Peaje Secundario (AD6-MT)", "Peaje secundario AD6-MT"),
              ("Peaje Secundario (CPSEE)", "Peaje secundario CPSEE"),
              ("Cargo Fijo", "Cargo fijo"),
              ("Cargo por Mantenimiento", "Cargo por mantenimiento y reposición"),
              ("Alumbrado Público", "Alumbrado público"),
              ("VAD - Horas Punta", "VAD en horas punta (distribución)"),
              ("VAD - Horas Fuera de Punta", "VAD en horas fuera de punta"),
              ("Exceso de Energía Reactiva Inductiva", "Exceso de energía reactiva inductiva"),
              ("Exceso de Energía Reactiva Capacitiva", "Exceso de energía reactiva capacitiva"),
              ("Otros", "Otros cargos")]
    for pref, name in peajes:
        add(pref, "PEN", name)
    out["subTotalPeajesPEN"] = money("Sub Total Peajes S/.")
    # el 'Sub Total S/.' y 'IGV (18%) S/.' y 'Total S/.' aparecen 3 veces (peajes, FOSE, …)
    amt = r"([\d,]+\.\d+)"
    sub_s = [num(x) for x in re.findall(r"Sub Total S/\.\s+" + amt, text)]
    igv_s = [num(x) for x in re.findall(r"IGV \(18%\) S/\.\s+" + amt, text)]
    tot_s = [num(x) for x in re.findall(r"(?<!Sub )Total S/\.\s+" + amt, text)]
    out["subTotalPENPeajes"], out["igvPENPeajes"], out["totalPENPeajes"] = sub_s[0], igv_s[0], tot_s[0]
    out["subTotalPENFose"], out["igvPENFose"], out["totalPENFose"] = sub_s[1], igv_s[1], tot_s[1]

    # ── Otros cargos (S/) ──
    fose = find("FOSE")
    if fose and len(fose.tokens) >= 4:
        g, tr, di, tot = (num(x) for x in fose.tokens[:4])
        out["lines"] += [
            {"concept": "FOSE · generación", "amount": g, "currency": "PEN"},
            {"concept": "FOSE · transmisión", "amount": tr, "currency": "PEN"},
            {"concept": "FOSE · distribución", "amount": di, "currency": "PEN"},
        ]
        out["fosePEN"] = tot
    ler = find("LER")
    if ler:
        out["lines"].append({"concept": "LER (electrificación rural)", "quantity": num(ler.tokens[0]), "unit": "MWh",
                             "unitPrice": num(ler.tokens[1]), "amount": num(ler.tokens[2]), "currency": "PEN"})
        out["lerPEN"] = num(ler.tokens[2])
        out["lerPricePENperMWh"] = num(ler.tokens[1])
    fise = find("FISE")
    if fise:
        out["lines"].append({"concept": "FISE (inclusión social energética)", "quantity": num(fise.tokens[0]), "unit": "MWh",
                             "unitPrice": num(fise.tokens[1]), "amount": num(fise.tokens[2]), "currency": "PEN"})
        out["fisePEN"] = num(fise.tokens[2])
        out["fisePricePENperKwh"] = num(fise.tokens[1]) / 100.0     # ctm S//kWh → S//kWh

    # resumen
    tp = [r for r in rows if r.concept.startswith("kallpageneracion") or r.concept.startswith("Total a pagar")]
    resumen = {}
    for r in rows:
        if r.concept.startswith("Total a pagar") or (r.concept.startswith("kallpa") and r.tokens and r.tokens[0] == "Total a pagar"):
            toks = ([r.concept] if r.concept.startswith("Total a pagar") else []) + r.tokens
            cur = "USD" if "US$" in toks else "PEN"
            resumen[cur] = num(toks[-1])
    out["totalUSD"] = resumen.get("USD", out["totalUSDInvoice"])
    out["totalPEN"] = resumen.get("PEN")
    return out


def _check(b: dict) -> list[str]:
    """Chequeos aritméticos: devuelve lista de discrepancias (vacía si todo cuadra)."""
    errs = []
    L = {l["concept"]: l for l in b["lines"]}
    close = lambda a, c, tol=0.05: abs(a - c) <= tol
    if not close(L["Subtotal energía"]["amount"] + L["Subtotal potencia"]["amount"], b["subTotalUSD"], 0.1):
        errs.append("subtotal US$ no cuadra")
    if not close(b["subTotalUSD"] + b["igvUSD"], b["totalUSDInvoice"], 0.05):
        errs.append("total US$ no cuadra")
    if not close(b["energyHpMWh"] + b["energyHfpMWh"], b["energyBrgMWh"], 0.01):
        errs.append("HP + HFP != BRG")
    pen = sum(l["amount"] for l in b["lines"] if l["currency"] == "PEN" and l["concept"] in
              {n for _, n in [("a", "Peaje principal (por kW)"), ("b", "Peaje secundario AD15-MT"), ("c", "Peaje secundario AD6-MT"),
                              ("d", "Peaje secundario CPSEE"), ("e", "Cargo fijo"), ("f", "Cargo por mantenimiento y reposición"),
                              ("g", "Alumbrado público"), ("h", "VAD en horas punta (distribución)"), ("i", "VAD en horas fuera de punta"),
                              ("j", "Exceso de energía reactiva inductiva"), ("k", "Exceso de energía reactiva capacitiva"), ("l", "Otros cargos")]})
    if not close(pen, b["subTotalPeajesPEN"], 0.05):
        errs.append(f"subtotal peajes no cuadra ({pen:.2f} vs {b['subTotalPeajesPEN']:.2f})")
    expected_pen = b["totalPENPeajes"] + b["totalPENFose"] + b["lerPEN"] + b["fisePEN"]
    if not close(expected_pen, b["totalPEN"], 0.05):
        errs.append(f"total S/ no cuadra ({expected_pen:.2f} vs {b['totalPEN']:.2f})")
    return errs


def build_bills(fx: float = FX_PEN_PER_USD) -> list[dict]:
    bills = []
    for p in list_pdfs():
        b = parse_bill(p)
        errs = _check(b)
        if errs:
            raise ValueError(f"{p.name}: {errs}")
        bills.append(b)
    bills.sort(key=lambda x: x["month"])
    return [finalize(b, fx) for b in bills]


def finalize(b: dict, fx: float) -> dict:
    L = {l["concept"]: l for l in b["lines"]}
    react = L["Exceso de energía reactiva inductiva"]
    sub_pen = b["subTotalPENPeajes"] + b["subTotalPENFose"] + b["lerPEN"] + b["fisePEN"]
    ex_igv = b["subTotalUSD"] * fx + sub_pen
    res = {
        "month": b["month"],
        "file": f"recibo-{b['month']}.pdf",
        "contractedKwHP": b["contractedKwHP"], "contractedKwHFP": b["contractedKwHFP"],
        "maxDemandHpKw": b["maxDemandHpKw"], "maxDemandHfpKw": b["maxDemandHfpKw"],
        "coincidentDemandKw": b["coincidentDemandKw"],
        "energyBrgMWh": b["energyBrgMWh"], "energyHpMWh": b["energyHpMWh"], "energyHfpMWh": b["energyHfpMWh"],
        "loadFactor": b["loadFactor"],
        "reactiveExcessKvarh": react["quantity"], "reactiveExcessPEN": react["amount"],
        "totalUSD": b["totalUSD"], "totalPEN": b["totalPEN"],
        "totalAllInPEN": round(b["totalPEN"] + b["totalUSD"] * fx, 2),
        "lines": b["lines"],
        # campos opcionales (aditivos al contrato)
        "totalAllInExIgvPEN": round(ex_igv, 2),
        "igvPEN": round(b["totalPEN"] + b["totalUSD"] * fx - ex_igv, 2),
        "fxPENperUSD": fx,
        "energyPriceUSDperMWh": b["energyPriceUSDperMWh"],
        "powerPriceUSDperKw": b["powerPriceUSDperKw"],
        "billedPowerKw": b["billedPowerKw"],
        "maxDemandHpAt": b["maxDemandHpAt"], "maxDemandHfpAt": b["maxDemandHfpAt"], "coincidentDemandAt": b["coincidentDemandAt"],
    }
    return res


def anonymize_bills(bills: list[dict], scale: float) -> list[dict]:
    """Escala cantidades y montos por un factor global fijo (los precios unitarios no cambian)."""
    out = []
    for b in bills:
        c = dict(b)
        for k in ("contractedKwHP", "contractedKwHFP", "maxDemandHpKw", "maxDemandHfpKw", "coincidentDemandKw", "energyBrgMWh", "energyHpMWh",
                  "energyHfpMWh", "reactiveExcessKvarh", "reactiveExcessPEN", "totalUSD", "totalPEN", "totalAllInPEN", "totalAllInExIgvPEN", "igvPEN", "billedPowerKw"):
            c[k] = round(c[k] * scale, 3 if k.startswith(("energy",)) else 2)
        lines = []
        for l in b["lines"]:
            nl = dict(l)
            nl["amount"] = round(l["amount"] * scale, 2)
            if "quantity" in nl and nl.get("unit"):
                nl["quantity"] = round(l["quantity"] * scale, 3)
            elif "unitPrice" in nl and not nl.get("unit"):
                nl["unitPrice"] = round(l["unitPrice"] * scale, 3)
            lines.append(nl)
        c["lines"] = lines
        out.append(c)
    return out
