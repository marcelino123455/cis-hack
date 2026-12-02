"""Escritura atómica de JSON (archivo temporal + rename) para que nadie lea JSON a medias."""
from __future__ import annotations

import json
import math
import os
import tempfile
from pathlib import Path

import numpy as np


def _clean(o):
    if isinstance(o, dict):
        return {str(k): _clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_clean(v) for v in o]
    if isinstance(o, np.ndarray):
        return [_clean(v) for v in o.tolist()]
    if isinstance(o, (np.floating, float)):
        f = float(o)
        return None if (math.isnan(f) or math.isinf(f)) else f
    if isinstance(o, np.integer):
        return int(o)
    if isinstance(o, np.bool_):
        return bool(o)
    return o


def write_json(path: Path, obj, *, indent: int | None = None) -> int:
    """Escribe ``obj`` en ``path`` de forma atómica. NaN/Inf -> null. Devuelve el tamaño en bytes."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    data = json.dumps(_clean(obj), ensure_ascii=False, separators=(",", ":") if indent is None else None, indent=indent)
    fd, tmp = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(data)
        os.chmod(tmp, 0o644)
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise
    return len(data.encode("utf-8"))


def round_list(a, nd=1):
    """Redondea una secuencia (NaN -> None)."""
    return [None if (x is None or (isinstance(x, float) and math.isnan(x))) else round(float(x), nd) for x in a]
