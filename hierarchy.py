#!/usr/bin/env python3

import pandas as pd

KEYS = ["Tablero", "Punto de Medicion", "Dispositivo"]
NA = "(sin dato)"

df = pd.read_csv('data_electric.csv')

# clean, so blanks and stray spaces don't create phantom groups
for c in KEYS:
    df[c] = (df[c].astype("string").str.strip()
             .replace("", pd.NA).fillna(NA))

s = df.groupby(KEYS, dropna=False).size().rename("n").sort_index()

total   = int(s.sum())
by_tab  = s.groupby(level=0).sum()
by_pun  = s.groupby(level=[0, 1]).sum()
leaf    = s                                    # level 2 = dispositivo

W = 40

def row(prefix, label, n, parent_n):
    pct = 100 * n / parent_n if parent_n else 0.0
    label = label if len(label) <= W else label[:W - 1] + "…"
    print(f"{prefix}{label:<{W}} {n:>7,} {pct:6.1f}%")

print(f"\nTOTAL {total:,} registros · {by_tab.size} tableros · "
      f"{by_pun.size} puntos de medición · {leaf.size} dispositivos")
print("=" * (W + 18))

for tab in by_tab.index:
    n_tab   = int(by_tab[tab])
    puntos  = by_pun.loc[tab]
    devices = leaf.loc[tab]
    print(f"\nTablero {tab}   ({n_tab:,} registros · "
          f"{puntos.size} puntos · {devices.size} dispositivos)")

    for j, pun in enumerate(puntos.index):
        n_pun   = int(puntos[pun])
        last_p  = j == len(puntos) - 1
        branch  = "└─" if last_p else "├─"
        row(f"{branch} ", f"Punto {pun}", n_pun, n_tab)

        sub   = devices.loc[pun]
        stem  = "   " if last_p else "│  "
        for k, dev in enumerate(sub.index):
            n_dev  = int(sub[dev])
            b2     = "└─" if k == len(sub) - 1 else "├─"
            row(f"{stem} {b2} ", f"Dispositivo {dev}", n_dev, n_pun)
