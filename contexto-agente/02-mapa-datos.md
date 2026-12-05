# 02 · Mapa de datos y scripts de procesamiento

> **Para qué sirve:** saber **qué archivos se leen**, **qué script los limpia / agrega / combina**, **qué JSON sale** y **qué código lo muestra** en el front, para poder actualizar un dato sin leer todo el código.
> **Cómo se verificó:** los imports del pipeline y los accesos a `data.*` del servidor y a `useDataset` de la web se leyeron en el código. Los números de este archivo (conteos, constantes) están contrastados con el repo; las cifras de negocio **no** se repiten aquí (viven en `docs/08-datos-y-metodologia.md`).
> Orquestador: [`00-orquestador.md`](00-orquestador.md) · Front end: [`01-mapa-frontend.md`](01-mapa-frontend.md)

## 0. Mapa en una sola imagen

```
 data/raw/  (CONFIDENCIAL, ignorado por git)                    shared/catalog.json (versionado, a mano)
  ├─ *.csv  (4,5 M filas, 1/min, 18 puntos)  ─┐                   ├─ ids de equipos, árbol (parentId)
  ├─ 6 × *.pdf (recibos)  ────────────────────┤                   ├─ csvPoint  → une CSV con el catálogo
  └─ unifilar .dwg/.blend/.html/.md ──(solo lectura humana, NO lo parsea ningún script)
                                              ▼                   ▼
                         pipeline/  (Python 3.12 · uv · DuckDB · numpy)  →  uv run build.py [--anonymize]
                         ┌─ FASE A  core.py → export_series.py ─► catalog · hourly · profiles · monthly · topology
                         ├─ FASE B  bills.py → prices.py ───────► bills  (+ precios en memoria)
                         └─ FASE C  analysis.py → findings.py → summary.py ─► findings · quality · meta · summary (SIEMPRE el último)
                                              ▼
                      data/processed/*.json  (reales, git los ignora)      data/sample/*.json  (anonimizados, SÍ se versionan)
                                              ▼   (prioridad: VATIO_DATA_DIR → processed → sample)
          server/src/dataset.ts  (lee 8 JSON, aplica plainFinding, cachea por mtime de summary.json)
             ├─ GET /api/data/<nombre>  ───────────────────────────────► web/src/data/useDataset.ts → vistas
             ├─ simulate.ts · agent/tools.ts · agent/offline.ts · bi/charts.ts  (segunda capa de cálculo, en caliente)
             └─ (web/vite.config.ts hace lo mismo desde disco si el servidor no está)
```

**Dos hechos que ahorran tiempo:**
1. **`quality.json` y `meta.json` NO los lee ningún código** (no están en `dataNames` de `server/src/dataset.ts` ni en la web). Existen como **evidencia/documentación** que cita `docs/08`. Se generan, pero ninguna pantalla los muestra.
2. **`hourly.json` y `bills.json` los baja la web pero ningún componente los pinta**; los consume el **servidor** (simulador, agente y BI). La web solo dibuja `profiles`, `summary`, `findings`, `monthly`, `topology` y `catalog`.

---

## 1. Archivos de entrada (qué se lee)

| Entrada | Dónde | Quién la lee | Notas |
|---|---|---|---|
| **CSV de medidores** | `data/raw/*.csv` (se toma el **primero** por orden alfabético: `core.find_csv()`) | `pipeline/core.py::load_dataset()` con DuckDB `read_csv(all_varchar=true)` | 4 508 280 filas, 1/min, 2026-04-01 → 2026-09-30. Columnas usadas: `Fecha, Hora, Punto de Medicion, Potencia activa total, Potencia reactiva total, Consumo de energía activa/reactiva hacia adelante, Voltaje RS/ST/RT, Corriente R/S/T, THD V/I A/B/C`. |
| **6 recibos PDF** | `data/raw/*.pdf` (todos) | `pipeline/bills.py::parse_bill()` vía `pdftotext -layout` (**requiere `poppler-utils`**) | Valida aritmética (`_check`); si un recibo no cuadra, el build **falla** (`ValueError`). |
| **Catálogo de equipos** | `shared/catalog.json` (versionado) | `pipeline/core.py::load_catalog()`; **también** servidor y web | Es la **única fuente de ids, nombres y árbol eléctrico**. Se escribió a mano a partir del unifilar y del CSV. Campo `csvPoint` = valor exacto de «Punto de Medicion»; `rawUnit` `MW`/`kW`; `measured`; `parentId`; `zone` (referencial para la maqueta). |
| Unifilar original | `data/raw/Diagrama unifilar.{dwg,blend,html}` y `… información extraída.md` | **Nadie (código)**. Referencia humana para construir/validar el catálogo | Contiene identificadores del cliente: **no copiar a ningún archivo versionado.** |
| Calendario de feriados | constante `HOLIDAYS` en `pipeline/tariff.py` | `tariff.py` | 10 fechas abr–set 2026 (entran en la definición de hora punta). |
| Tipo de cambio | constante `FX_PEN_PER_USD = 3.50` en `pipeline/bills.py` | `bills.py`, `build.py` | El recibo no lo trae: **supuesto**, documentado en `meta.json`. |

**Catálogo en cifras:** 23 equipos, 18 medidos (los 5 no medidos: `grid, mv-cell, tr-1, tr-2, generator`). Unidad cruda `kW` solo en `light-1..4` y `td-fe`; el resto `MW` (×1000).

```
grid → mv-cell → tr-1 → tg-tr1 → light-1..4
                       → tta-normal → tge → td-fe
                 tr-2 → tg-tr2 → chiller-1, chiller-2, pump-primary, pump-secondary, ahu-1, ahu-2, ventilation, hvac-sub
generator → tta-emergency → tge      (esta arista extra la agrega export_series.topology_json)
```

---

## 2. Scripts de procesamiento (`pipeline/`)

Se ejecuta con `cd pipeline && uv run build.py` (reales → `data/processed/`) o `uv run build.py --anonymize` (→ `data/sample/`). Atajos de la raíz: `npm run data`, `npm run data:sample`. Dependencias: `duckdb`, `numpy` (+ `pytest` en dev). `--phase A` genera solo la Fase A.

### 2.1 Qué hace cada script

| Script | Etapa | Entra | Sale / función clave | Limpia · agrega · combina |
|---|---|---|---|---|
| `build.py` | **orquestador** | CLI (`--anonymize`, `--phase`) | llama a todo; define `ANON_SCALE` y `ANON_NOISE` (valores no documentados a propósito); `bill_notes()` | combina todas las fases; **escribe `summary.json` al final** |
| `core.py` | **LIMPIA** | CSV + catálogo | `load_dataset()` → `Dataset` (series horarias `kw`/`kvar`/`nmin`, tabla DuckDB `minute`); `fill_gaps_typical()`, `month_sums()`, `minute_matrix()`; constantes `START/END`, `MIN_MINUTES_PER_HOUR=30`, `NEG_TOLERANCE_KW=3`, `HEADS`, `HVAC_CHILDREN`, `LIGHTS` | recorta nombres, convierte MW→kW, **promedia duplicados** (punto, minuto), negativos > −3 kW → 0 (resto → null), promedia el minuto en hora (null si < 30 min con dato). Anonimiza (factor global fijo + ruido determinista) si `--anonymize`. |
| `tariff.py` | regla de negocio | `core` (T, HOUR, DOW) | `HP_MASK` / `HFP_MASK` (18–23 h, lun–sáb, sin feriados), `HP_DEFINITION` | define hora punta; validada contra los recibos en `summary.hp_validation` |
| `export_series.py` | **AGREGA** (Fase A) | `Dataset`, catálogo | `hourly_json`, `profiles_json`, `monthly_json`, `topology_json` | horario → perfil de día típico (laborable/fin de semana, p10/p90) → mensual (kWh, pico de 15 min, HP/HFP). `topology_json` deriva niveles de `parentId`. |
| `bills.py` | **LIMPIA** (Fase B) | PDFs | `build_bills()` → lista de recibos; `anonymize_bills()` | parsea texto del PDF, valida sumas, calcula `totalAllInExIgvPEN` (sin IGV) |
| `prices.py` | **COMBINA** (Fase B) | recibos + FX | `compute_prices()` → `Prices` | precio marginal por kWh (energía + peajes AD15/AD6 + LER + FISE), precio por kW de demanda, precio reactivo, recibo medio. **Todo sin IGV.** |
| `analysis.py` | **AGREGA** (Fase C) | `Dataset` | `Facts`: matriz minuto×día por equipo clave, `store_hours()` (horario inferido), arranque/parada del HVAC, `light_scale()` (corrige sub-medidores ×0,923), `hourly_profile()` | hechos medidos que respaldan los hallazgos; `OPEN_H, CLOSE_H = 10, 22` |
| `findings.py` | **COMBINA** (Fase C) | `Facts`, `Prices`, recibos | 7 funciones `f_*` → `build_findings()` (ordena por `base` y asigna `rank`) | cruza consumo + precios + recibos en ahorros low/base/high con `calc.formula` reproducible. Los textos que escribe aquí **se sobrescriben en la web y el servidor** (ver §5, trampa 1). |
| `summary.py` | **COMBINA** (Fase C) | todo lo anterior | `build_summary()`, `build_quality()`, `build_meta()`, `data_quality_notes()`, `hp_validation()` | KPIs de portada, cobertura vs. recibo (≈ 82 %), calidad, supuestos |
| `io_utils.py` | utilidad | — | `write_json()` atómico (archivo temporal + `os.replace`), NaN/Inf → `null` | evita que el servidor lea un JSON a medias |

**Orden de dependencias (importaciones reales):** `build → {core, analysis, bills, export_series, findings, prices, summary, io_utils}`; `analysis → {core, tariff}`; `findings → {analysis, core, prices}`; `summary → {analysis, core, findings.sp, prices, tariff}`; `export_series → {core, io_utils, tariff}`; `tariff → core`; `bills → core.RAW_DIR`; `prices` solo numpy.

> **Archivo huérfano:** `hierarchy.py` (en la **raíz**, no en `pipeline/`) lee un `data_electric.csv` que **no existe** en el repo. Es un script exploratorio suelto; no forma parte del flujo. Ignóralo.

### 2.2 Los 7 hallazgos (qué función los produce)

| `id` | Función (`pipeline/findings.py`) | Categoría | Insumo principal |
|---|---|---|---|
| `peak-demand` | `f_peak_demand` | demanda | recibos + precio por kW |
| `reactive-charge` | `f_reactive` | tarifa | recibos (reactiva) |
| `hvac-early-start` | `f_early_start` | horarios | `Facts.M['tg-tr2']`, arranque del HVAC |
| `night-lights` | `f_night_lights` | iluminacion | luces 23–8 h × `light_scale` |
| `hvac-late-stop` | `f_late_stop` | horarios | kW 21–22 h, ago–set vs abr–jun |
| `energy-price-spike` | `f_price_spike` | tarifa | precio de la energía por mes (**no se suma** al total) |
| `coverage-gap` | `f_coverage` | datos | cobertura medido/facturado |

Añadir/quitar un hallazgo toca **cuatro** sitios: `findings.py` (cálculo) → `shared/findingCopy.ts` (redacción llana por `id`) → `web/src/ui/hud/model.ts::simSpecFor` (qué simulador le corresponde, por regex) → tests (`pipeline/tests/test_findings.py`). `summary.py::build_summary` además busca por `id` el hallazgo `energy-price-spike`.

---

## 3. Salidas (los 10 JSON) y quién los consume

Todos los JSON salen con el mismo nombre en `data/processed/` y `data/sample/`. El contrato tipado está en **`shared/types.ts`** (cambios solo **aditivos**).

| JSON | Lo escribe | Tipo (`shared/types.ts`) | ¿API? | Consumidores en el **servidor** | Consumidores en la **web** (quién lo pinta) |
|---|---|---|:-:|---|---|
| `catalog.json` | `build.py` (copia de `shared/catalog.json`; anonimiza el sitio) | `Catalog` | ✔ | `agent/tools.ts` (`get_installation`, `get_equipment`), `agent/offline.ts`, `simulate.ts`, `bi/charts.ts` | `useDataset.byId` → 3D (`live.ts`), unifilar, HUD (`EquipmentPanel`, `model.ts`), chat, BI (lista de equipos) |
| `hourly.json` | `export_series.hourly_json` | `HourlyData` | ✔ | `simulate.ts`, `agent/tools.ts` (`query_period`), `bi/charts.ts`, `bi/rules.ts` | guardado en el store, **no se pinta** |
| `profiles.json` | `export_series.profiles_json` | `Profiles` | ✔ | `agent/tools.ts` (`get_profile`, `get_equipment`) | **3D (todo el brillo y animación)**, unifilar (kW por nodo), HUD (EquipmentPanel, Dock, Overview vía `useModel`) |
| `monthly.json` | `export_series.monthly_json` | `Monthly` | ✔ | `agent/tools.ts` (`get_equipment`: kWh, % del total, costo) | HUD → `EquipmentPanel` («mes a mes») |
| `topology.json` | `export_series.topology_json` | `Topology` | ✔ | `agent/tools.ts` (`get_installation`) | **solo el unifilar** (`ui/unifilar/layout.ts`) |
| `bills.json` | `build.py` (tras `bills.py` + `bill_notes()`) | `Bill[]` | ✔ | `agent/tools.ts` (`get_bill`), `agent/offline.ts`, `simulate.ts` (`power_factor_fix`) | guardado en el store, **no se pinta** |
| `findings.json` | `findings.build_findings` | `Finding[]` | ✔ (con `plainFinding` aplicado) | `agent/tools.ts` (`list_findings`, `get_finding`), `agent/offline.ts` | HUD, modo atención, chat, demo y ficha piloto en el mapa |
| `summary.json` | `summary.build_summary` (**siempre al final**) | `Summary` | ✔ | `agent/tools.ts` (`get_summary`), `simulate.ts` (precios, horario), `bi/charts.ts` (precio) | HUD (incluida cabecera de atención), 3D (precio por kWh), unifilar, BI (KPIs) y mapa piloto |
| `quality.json` | `summary.build_quality` | — (sin tipo) | ✘ | — | — (solo evidencia para `docs/08`) |
| `meta.json` | `summary.build_meta` | — (sin tipo) | ✘ | — | — (supuestos, FX, definición de HP, glosario) |

**Campos opcionales** que el pipeline agrega y que **no** están todos en `shared/types.ts`: la web los lee con el casteo `extras()` de `ui/hud/model.ts`. Si los promueves a `types.ts`, hazlo aditivamente.

**Cómo detecta el servidor que hay datos nuevos:** `createDatasetLoader` compara el `mtime` de `summary.json`; por eso el pipeline lo escribe **al final** y de forma atómica. Si el servidor está corriendo, recarga solo al terminar el build.

---

## 3b. El mes como eje (cálculo en caliente, sin regenerar datos)

`shared/months.ts` (puro, lo usan web y servidor): `monthFacts(bills, fx)` → por mes: recibo sin IGV y con IGV, energía facturada (MWh, HP/HFP), precio de la energía (US$/MWh), **precio marginal S/ por kWh** (misma fórmula que `pipeline/prices.py`, comprobada contra `meta.json → prices.monthly`), demanda máxima **con la hora de esa misma demanda** (`maxDemandAt`; `maxDemandHpAt` es solo la de hora punta); `buildMonthProfiles(hourly, month|null)` → día típico por equipo de un mes (con `null` reproduce `profiles.json`, dif. ≤ 0,01); `monthRangeDates`, `monthLongLabel`. Prueba: `server/test/months.test.ts`. **No hay un JSON nuevo:** salen de `bills.json` y `hourly.json`. Si cambian los nombres de las líneas del recibo (`"Peaje secundario AD15-MT"`, `"LER (electrificación rural)"`, `"FISE (inclusión social energética)"`) hay que actualizar `monthFacts`.

Consumidores nuevos: web `useDataset.monthFacts/selectMonth/useMonthFacts` y `profiles` activo; servidor `bi/charts.ts` (la métrica `pen` usa el precio de **cada mes**), `agent/tools.ts` (`set_month`, `get_month_facts`, `get_profile` con `month`) y `agent/offline.ts` («¿por qué subió el recibo en julio?», «compara abril con setiembre»).

## 3c. Cifras del mapa multisede

`shared/sites.ts` reúne los nombres y coordenadas de 11 tiendas Oechsle procedentes de OpenStreetMap. Centro Cívico es la ubicación referencial de la piloto. En la demo pública, `siteFigures()` toma de `summary.json` la factura mensual promedio y el ahorro directo anual, que divide entre 12 para el mapa. De `findings.json` toma los tres mayores ahorros directos. Las otras diez usan factura, pérdida evitable y 2–3 problemas ilustrativos definidos en el catálogo.

`portfolio()` ordena por pérdida mensual evitable y suma los totales (S/ 937 446 de factura y S/ 24 758 evitables al mes con la muestra). `PortfolioMap.tsx` solo incorpora al mapa el resumen de la piloto si la fuente es `sample`. Sin la muestra lista, usa las cifras de respaldo del catálogo. Las herramientas del servidor reciben el dataset activo. El 3D de las tiendas de demostración reutiliza la maqueta piloto y lleva un aviso permanente. Pruebas en `server/test/sites.test.ts` y criterio de presentación en `docs/10` §8.

## 3d. Verificación de cifras (2026-12-05)

| Qué compara | Comando | Resultado (datos reales) |
|---|---|---|
| API y herramientas del agente vs **SQL independiente** sobre `vatio.sqlite` | `cd server && node --import tsx scripts/verify-figures.ts --dir ../data/<sample\|processed>` | 1 041 OK · 0 FALLA · 13 no verificables |
| Lo que **escribe y dice el modelo real** vs las fuentes (texto y `--voz`) | `cd server && node --import tsx scripts/verify-chat.ts [--solo id,id] [--voz]` | 17 casos, en texto y en voz (`--voz`), 0 fallas con datos reales; `lib/numbers.ts` entiende formatos peruanos («S/ 47 900», «127,52», «unos 3 mil»), unidades y redondeo, y detecta cifras características de la muestra |

`verify-chat` compara por valor y unidad (puede aceptar una cifra correcta atribuida al inciso equivocado). Cada corrida usa el modelo real y su salida con `processed` es confidencial. Ver `docs/10` §12.

**¿Los datos de Centro Cívico son los reales?** Con `npm run dev` sí (`/api/health` → `dataset: "processed"`; los totales medidos y los recibos coinciden con el CSV y con los PDF). `data/sample` es solo la versión anonimizada para el repo público.

## 4. Capa de cálculo en caliente (servidor): lo que NO viene precalculado

No todo está en los JSON. Estos módulos recalculan sobre ellos y son la fuente de cualquier cifra que no sea un hallazgo:

| Módulo | Qué calcula | Lee |
|---|---|---|
| `server/src/dataset.ts` | carga los 8 JSON, **reescribe el texto de los hallazgos** (`plainFinding`), cachea | los 8 |
| `server/src/series.ts` | utilidades de hora de Lima (`limaStart`, `totalKw`) y formato (`soles`, `energy`, `power`, `clock`) | — |
| `server/src/simulate.ts` | las 6 simulaciones what-if (`chiller_late_start`, `chiller_early_stop`, `lights_off_hours`, `night_baseload_cut`, `peak_shave`, `power_factor_fix`) → `SimResult` | `hourly`, `summary.money`, `summary.energy.storeOpenHours`, `catalog`, `bills` |
| `server/src/agent/tools.ts` | 28 herramientas para chat y 29 para voz (`show_figures` es exclusiva de voz). Mes: `set_month`, `get_month_facts`, `get_profile` con mes opcional. Sedes: `list_sites`, `open_site`, `show_portfolio` | dataset activo y `shared/sites.ts` |
| `server/src/agent/offline.ts` | planificador sin modelo (palabras clave → las mismas herramientas) | `catalog`, `findings`, `bills`, `summary` |
| `server/src/bi/charts.ts` | `buildChart(spec)`: agrupa horas → hora/día/mes/hora del día/equipo; kW, kWh, S/ (= kWh × precio marginal) | `hourly`, `catalog`, `summary.money.marginalPricePerKwhPEN` |
| `server/src/spend.ts`, `voice/limits.ts` | topes de gasto de IA y de voz | `server/.gasto.json`, `server/.voz.json` |

> **Regla de consistencia:** el simulador, el agente y el BI valoran la energía con **el mismo precio** `summary.money.marginalPricePerKwhPEN` (sin IGV). Si cambias cómo se calcula en `pipeline/prices.py`, cambian los tres a la vez (y los hallazgos).

---

## 5. Trampas y supuestos que cambian los números (léelas antes de tocar datos)

1. **El texto del hallazgo NO vive donde se calcula.** `findings.py` escribe título/explicación/acciones técnicos, pero `shared/findingCopy.ts` los **sustituye por `id`** al cargar (web y servidor). Para cambiar lo que se *lee*: edita `findingCopy.ts`. Para cambiar una *cifra*: `findings.py` + regenerar. Si `findings.py` crea un `id` nuevo sin entrada en `findingCopy.ts`, se muestra el texto técnico original.
2. **Sin IGV.** Todas las cifras de ahorro y `avgMonthlyBillPEN` excluyen IGV (se recupera como crédito fiscal). La UI lo dice una vez en el Resumen.
3. **Anualización.** Energía = valor diario del patrón reciente (jul–set) × 365; recibo (reactiva, potencia) = promedio mensual × 12. El periodo (abr–set) **no incluye verano**: las cifras anuales pueden subestimar HVAC.
4. **Cobertura ≈ 82 %.** Lo medido (TG-TR1 + TG-TR2 + TGE) no explica todo el recibo; es un hecho que se muestra (hallazgo `coverage-gap`), no un error.
5. **Escalas.** `rawUnit: 'MW'` ⇒ ×1000. Los sub-medidores de luces (`light-1..4`) leen ~8 % más que `tg-tr1`: los kWh de luces en ranking y hallazgos se corrigen con `light_scale()`. La reactiva de las pinzas (`light-*`, `td-fe`) se descarta.
6. **Huecos.** Una hora con < 30 min de lectura queda `null` en `hourly.json`; los **totales** se completan con el promedio del mismo mes/tipo de día/hora, las series publicadas **no**. Cualquier código que sume `hourly` debe tolerar `null`.
7. **Perfiles.** «laborable» = lun–vie (feriados incluidos); `p10/p90` solo laborables. El 3D y el unifilar dependen de estos 24 valores, no de `hourly`.
8. **Hora punta.** 18:00–23:00 lun–sáb sin feriados (la que mejor reproduce el reparto HP/HFP del recibo). Si cambias `tariff.py`, cambian `monthly.hpKwh/hfpKwh`, la validación y el hallazgo de demanda.
9. **FX = S/ 3,50 por US$** (supuesto). Sensibilidad documentada en `meta.json`.
10. **Hora de Lima.** Todo en UTC−5. `hourly.startISO` = `2026-04-01T00:00:00-05:00`; el servidor usa `limaStart()` para no desplazar días.
11. **Anonimizado.** Magnitudes escaladas por un factor global fijo (no se publica) y ruido pequeño determinista (`hash`, sin semilla aleatoria → reproducible). Precios unitarios **no** cambian, así que porcentajes y cobertura son idénticos. `Tienda Demo`, `id: demo`, `contractedKw` escalado. Tras anonimizar se **recalcula todo**, por eso la muestra es coherente consigo misma (sus cifras difieren de las reales).
12. **Confidencialidad.** `data/raw/` y `data/processed/` están en `.gitignore`. Solo `data/sample/` va al repo. `pipeline/tests/test_sample.py` verifica que no se cuele ningún identificador del cliente. **Nunca** pegues datos de `raw/` en prompts a servicios externos.

---

## 6. Recetas: «cambió X, ¿qué regenero?»

| Cambió… | Hacer | Verificar |
|---|---|---|
| Llegó un CSV/PDF nuevo en `data/raw/` | `npm run data` (reales) y `npm run data:sample` (anonimizada) | `npm test` (los tests de datos reales se omiten solos sin `raw/`) |
| Un equipo nuevo, o cambia el árbol eléctrico | editar `shared/catalog.json` → `npm run data:sample` → ver [`01-mapa-frontend.md`](01-mapa-frontend.md) §5 (PARTS, plainNames, icons) | unifilar y 3D; `pipeline/tests/test_contract.py` |
| Cambia una regla de hallazgo o su cifra | `pipeline/findings.py` (+ `analysis.py` si es un hecho nuevo) → `npm run data:sample` | `pipeline/tests/test_findings.py`; `summary.savings` debe seguir = suma de hallazgos operativos |
| Cambia la **redacción** de un hallazgo | `shared/findingCopy.ts` (sin regenerar datos) | `server/test/dataset.test.ts` |
| Cambia el FX o un precio | `pipeline/bills.py` (`FX_PEN_PER_USD`) o `prices.py` → regenerar | cifras del Resumen y del simulador |
| Cambia la definición de hora punta/feriados | `pipeline/tariff.py` → regenerar | `summary.hp_validation` (error RMS) en `quality.json` |
| Añadir un campo al JSON | agregarlo **opcional** en `shared/types.ts`; productor en `pipeline/`; consumo en web/servidor | `npm run typecheck` |
| Cambia el factor de anonimizado | `pipeline/build.py` (`ANON_SCALE`, `ANON_NOISE`) → `npm run data:sample` | `pipeline/tests/test_sample.py` |

**Requisitos de entorno del pipeline:** `uv` (Python ≥ 3.12), `pdftotext` (poppler) en el PATH, y los datos originales en `data/raw/`. **Sin `data/raw/` no puedes regenerar nada**: trabaja con `data/sample/` (ya versionada) y no corras el build. Los tests del servidor y `test_contract`/`test_sample` sí corren, porque leen `data/sample/`.

## 7. Pruebas relacionadas con datos

| Suite | Cubre | Necesita `raw/` |
|---|---|:-:|
| `pipeline/tests/test_data.py` | limpieza, suma de hijos HVAC ≈ `tg-tr2`, cobertura ≈ 82 %, definición de HP, horario inferido | ✔ |
| `pipeline/tests/test_bills_prices.py` | 6 recibos parsean y cuadran, anomalía de setiembre = precio de la energía | ✔ |
| `pipeline/tests/test_findings.py` | contrato de hallazgos, orden, que el precio de la energía no se sume | ✔ |
| `pipeline/tests/test_contract.py` | forma de los JSON de `data/sample/` | ✘ |
| `pipeline/tests/test_sample.py` | la muestra no contiene identificadores del cliente | ✘ |
| `server/test/dataset.test.ts`, `simulate.test.ts`, `offline.test.ts`, `bi.test.ts` | carga por `mtime`, simulaciones, planificador sin conexión, BI | ✘ (leen `data/sample/` con `loadSample` de `test/support.ts`) |

Comandos: `npm test` (servidor + pipeline), `cd pipeline && uv run pytest -q`, `npm run typecheck`.
