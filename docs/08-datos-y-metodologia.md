# Datos y metodología — cómo se obtuvo cada cifra de Vatio

> Responsable: pipeline de datos (`pipeline/`). Todo se reproduce con `cd pipeline && uv run build.py` (datos reales → `data/processed/`, ignorado por git) y `uv run build.py --anonymize` (→ `data/sample/`, apto para el repo MIT). Pruebas: `uv run pytest` (26 pruebas; las que necesitan `data/raw` se omiten si no está).

## 1. Entradas y salidas

| Entrada | Detalle |
|---|---|
| CSV de medidores | 4 508 280 filas, 1 lectura/minuto, 2026-04-01 → 2026-09-30, 18 puntos (ver `shared/catalog.json`) |
| 6 recibos PDF | abril–setiembre 2026, leídos con `pdftotext -layout` y validados aritméticamente |
| `shared/catalog.json` | ids, jerarquía eléctrica y `rawUnit` de cada punto |

Salidas en `data/processed/` (y `data/sample/`): `catalog, hourly, profiles, monthly, topology, bills, findings, summary` (contrato `shared/types.ts`) + `quality.json` (calidad y validaciones) + `meta.json` (supuestos, FX, definición de HP, glosario). `summary.json` se escribe **siempre al final** y de forma atómica (archivo temporal + rename): el servidor y Vite sirven `data/processed` solo cuando existe.

Campos **opcionales añadidos** al contrato (aditivos, no rompen nada): `Bill.{totalAllInExIgvPEN, igvPEN, fxPENperUSD, energyPriceUSDperMWh, powerPriceUSDperKw, billedPowerKw, maxDemandHpAt, maxDemandHfpAt, coincidentDemandAt}`, `BillLine.priceUnit`, `Summary.money.{avgMonthlyBillWithIgvPEN, recentMonthlyBillPEN, marginalPricePerKwhPENPreSpike, marginalPricePerKwhPENLatest, pricePerKwPeakWithVadPENmonth, reactivePricePerKvarhPEN, igvIncluded}`, `Summary.energy.closedHoursPctRecent`, `Summary.demand.avgBilledCoincidentKw`, `Summary.savings.{excludesNegotiation, negotiationUpsidePEN, overlapPEN}`.

## 2. Limpieza del CSV

1. **Nombres:** `Punto de Medicion` se recorta (`trim`) y se cruza con `csvPoint` del catálogo.
2. **Escalas:** `Potencia activa total` viene en **MW** para cabeceras, chillers, bombas, UMAs, ventilación y subtablero (×1000 → kW) y en **kW** para TD-A1..A4 y TD-FE. Verificación independiente: la integral de la potencia coincide con el Δ del contador de energía activa («hacia adelante», en kWh) dentro de ±1 % en todos los puntos (`quality.json → scaleCheck`).
3. **Duplicados:** 785 claves (punto, minuto) repetidas (795 filas sobrantes) → se promedian.
4. **Negativos:** lecturas entre −3,6 y 0 kW (ruido de medición en chillers, TG-TR2 y transferencias) → 0; si fuera < −3 kW se descartaría (no ocurrió).
5. **Huecos:** 1 619 minutos sin ninguna lectura (0,6 %); 30 huecos de más de 5 minutos; el mayor, **258 min el 2026-09-15** (14:21–18:38; también 245 min el 2026-07-15). No se inventa nada: una hora con < 30 minutos de lectura queda `null`. Solo para **totales de energía/costo** (no para las series publicadas) los huecos se completan con el promedio del mismo mes, tipo de día (L–V / S–D) y hora.
6. **Series horarias:** `hourly.json` = kW medio de cada hora (4 392 horas, índice 0 = 2026-04-01 00:00 hora de Lima). `kvar` solo para puntos fiables; **los sub-medidores por pinza (TD-A*, TD-FE) reportan reactiva imposible (±miles de var) y se excluyen**.
7. **Perfiles:** «laborable» = lunes–viernes (feriados incluidos), «fin de semana» = sábado–domingo; `p10/p90` sobre días laborables.
8. **Mensuales:** `kwh` y `hp/hfp` usan la serie completada; `peakKw` = máximo de los promedios de 15 min (con ≥ 8 minutos de dato).

### Jerarquía eléctrica (confirmada con los datos)
- TG-TR2 = Σ 8 hijos HVAC: correlación horaria > 0,99, energía dentro de 1 % (549,7 MWh vs 547,9 MWh).
- TTA «Red normal» ≈ TGE (176,6 vs 185,9 MWh; el TGE mide un 5 % más).
- **Sub-medidores de luces vs TG-TR1:** los 4 pisos suman 420 MWh frente a 388 MWh de TG-TR1 (**+8,3 %**; el doc 07 decía ~5 %). Se confía en TG-TR1 (analizador de 4000 A) y los kWh de luces en ranking y hallazgos se corrigen ×0,923.
- Red de emergencia (generador) = 0 kW en todo el periodo.
- TD-FE explica solo 21 % de la energía del TGE (38 de 186 MWh).

## 3. Hora punta (HP): definición descubierta

Se probó contra el reparto HP/HFP de los 6 recibos (modelo: HP facturada = a·HP_medida + b·horas_HP, con a y b ajustados; así se absorbe la carga no medida). Resultado (`quality.json → hp`):

| Definición | Error RMS |
|---|---|
| **18:00–23:00, lunes a sábado, sin feriados nacionales (adoptada)** | **0,45 %** (errores mensuales −0,8 % a +0,7 %) |
| 18–23, lunes a viernes, sin feriados | 1,97 % |
| 19–23, todos los días | 3,32 % |
| 18–23, todos los días | 3,41 % |
| 18–23, lunes a sábado (con feriados) | 3,82 % |
| 18–23, lunes a viernes | 5,14 % |
| 17–22, lunes a viernes | 5,51 % |

Quitar cualquiera de los 8 feriados entre semana (2/4, 3/4, 1/5, 29/6, 23/7, 28/7, 29/7, 6/8) empeora el ajuste, así que la hora punta **no aplica en feriados**. Los domingos tampoco. Con esa definición, el modelo da `a = 1,145` y `b ≈ 30 kW` de carga plana no medida. Además, la hora de las demandas máximas del recibo coincide con los picos de 15 min de las cabeceras medidas (etiqueta = fin del intervalo) y la «demanda coincidente» siempre cae a las **18:45 o 19:00**.

## 4. Recibos y precios

- **Aritmética verificada:** HP + HFP = BRG; subtotales + IGV = totales; peajes; `Total a pagar` en US$ y S/ (6/6 recibos cuadran).
- **FX:** el recibo **no** trae tipo de cambio → supuesto **S/ 3,50 por US$** (`meta.json → fx`). ±S/ 0,20 por US$ mueve el recibo medio ±3,4 %, el precio marginal ±4,7 % y el precio por kW ±2,2 %.
- **Sin IGV:** todas las cifras de ahorro y `avgMonthlyBillPEN` excluyen IGV (se recupera como crédito fiscal). Con IGV: `avgMonthlyBillWithIgvPEN`.
- **Recibo medio** (sin IGV): S/ 123 731 al mes (con IGV: S/ 145 052); anualizado S/ 1,48 M. **Ojo:** jul–set promedia S/ 155 154 al mes (`recentMonthlyBillPEN`); si el precio de julio en adelante persiste, la cifra anual real sería ≈ S/ 1,86 M.
- **Precio marginal por kWh evitado** = generación (US$/MWh × FX) + peaje secundario AD15-MT + AD6-MT + LER + FISE, sin IGV. FOSE no se incluye (no es proporcional al kWh evitado). Promedio ponderado por energía = **S/ 0,321/kWh** (referencia de todos los hallazgos); abril–junio S/ 0,189; julio–setiembre S/ 0,462; setiembre S/ 0,511.
- **Precio por kW de demanda** = peaje principal + potencia (US$ × FX) = **S/ 59,6 por kW-mes** (cobrados sobre la demanda coincidente de HP); con el VAD de horas punta (≈ S/ 15,5) sería S/ 75,1. El VAD no siguió al pico mensual (su cantidad facturada fue 647 → 596 kW, no coincide con la demanda del mes), por eso solo entra en el caso alto.
- **Costo medio todo incluido:** S/ 0,542/kWh (total sin IGV / energía de la barra BRG).

### Anomalía del recibo de setiembre (confirmada: no es un error)
El total en US$ de setiembre (39 210) es **2,8×** el de abril (14 153), pero **no es un cobro único**: julio (33 538) y agosto (32 786) también están en ese nivel. La causa es el **precio unitario de la energía**: 38,59 → 39,15 → 39,20 (abr–jun) → **103,85 (jul) → 110,67 (ago) → 127,52 US$/MWh (set)**, mientras la energía bajó (227 → 214 MWh). El peso de la energía en el recibo pasó de 35 % a 63 %. También subieron el peaje secundario AD6-MT (2,20 → 3,51 ctm/kWh) y el FISE. El sobrecosto jul–set frente al precio de abr–jun suma ≈ S/ 173 mil (sin IGV). Hallazgo `energy-price-spike` (tarifa).

## 5. Cobertura del 82 %

Energía medida (TG-TR1 + TG-TR2 + TGE, con huecos completados) / energía activa BRG del recibo: **80,8–83,1 % por mes, 82,0 % en total** (1 123,5 vs 1 370,3 MWh). Los 247 MWh restantes (≈ S/ 134 mil a precio medio) serían pérdidas de los transformadores y cargas sin medidor. Coherente con otras pruebas: la demanda máxima del recibo es 12–16 % mayor que el pico de 15 min de las cabeceras; la reactiva medida menos 30 % de la energía activa explica 70–90 % del exceso facturado (`quality.json → reactiveCheck`).

## 6. Horario de la tienda y energía con la tienda cerrada

- La curva minuto a minuto de las luces (suma de 4 pisos) cruza el 50 % entre la base nocturna y la meseta a las **09:46** y baja del 50 % a las **22:05** → horario inferido **10:00–22:00**, todos los días (sin diferencia con fines de semana). Las luces empiezan a subir ~09:35 (preparación) y decaen hasta ~23:00 (limpieza).
- **Energía con la tienda cerrada** (22:00–10:00): **14,7 %** de la energía medida en 6 meses (165 MWh); 16,5–18,8 % en abril–junio y **10,3–11,9 % en julio–setiembre**. Por equipo: TGE 51 MWh (27 % de su energía; base casi constante 9–15 kW), luces 59 MWh (piso 2: 25 MWh), TG-TR2 45 MWh (casi todo es el aire que arranca antes de las 10:00).

## 7. Hallazgos (fórmulas y supuestos)

Regla general: **lo conservador gana**; caso base = patrón reciente (jul–set) y precio promedio; `low/base/high` reflejan incertidumbre del factor de efectividad. Ahorros de energía = valor diario × 365; ahorros de recibo (reactiva, potencia) = promedio mensual × 12. No hay solape entre hallazgos (energía en ventanas distintas: arranque < 9:30, apagado 21–22 h, luces 23–8 h; la reducción de potencia no cuenta la energía de esa hora). Los textos están en `findings.json`; aquí el resumen de cálculo:

> Las cifras de esta tabla y del total que sigue son las de los **datos reales** (`data/processed/`, confidenciales). `data/sample/` está anonimizado y da otras (p. ej. ahorro base S/ 43 900, rango 27 900–78 100; ver §9): para video, láminas y capturas públicas usa las de la muestra.

| # | id | Ahorro anual S/ (low / base / high) | Confianza | Fórmula resumida |
|---|---|---|---|---|
| 1 | `peak-demand` | 10 700 / 17 900 / 36 000 | media | kW reducidos (15/25/40) × S/ 59,6 (alto: S/ 75,1) × 12; la potencia facturada se mide a las 18:45–19:00 |
| 2 | `reactive-charge` | 9 200 / 11 800 / 13 100 | alta | recargo mensual medio del recibo (S/ 1 090) × 12 × (70/90/100 %); inversión S/ 3 000–20 000 |
| 3 | `hvac-early-start` | 3 200 / 7 100 / 12 400 | media | energía del aire antes de las 9:30 sobre su base nocturna (76 kWh/día jul–set; 117 en 6 meses) × k neto (0,6/0,8/0,9) × 365 × S/ 0,321 |
| 4 | `night-lights` | 4 000 / 6 000 / 16 200 | media | energía de luces 23–8 h corregida ×0,923 (jul–set anualizada 25 MWh; 6 meses 63 MWh) × (1 − 25 % inevitable) × precio |
| 5 | `hvac-late-stop` | 3 400 / 5 100 / 6 800 | media | (kW 21–22 h en ago–set − abr–jun) = 58 kWh/día × (0,5/0,75/1) × 365 × precio |
| 6 | `energy-price-spike` | 0 / 0 / 109 400 | baja | cada US$ 1/MWh menos = S/ 9 600/año (2 742 MWh × 3,5); alto = −10 % del precio jul–set. **No se suma al total** |
| 7 | `coverage-gap` | 0 / 0 / 0 | alta | brecha de 18 % de cobertura (hallazgo de datos) |

**Ahorro total conservador (sin precio de energía): S/ 47 900 base (rango 30 500–84 500) ≈ 3,2 % del recibo anual**; la negociación del precio aporta hasta S/ 109 mil adicionales (`negotiationUpsidePEN`).

### Notas por hallazgo
- **Arranque anticipado.** El doc 07 decía «Chiller 1 ~07:00, Chiller 2 ~09:00»; lo medido: en abril–junio el arranque típico era 07:00–08:35; **desde julio es 08:45–09:00** (Chiller 1) y ~09:35 (Chiller 2), a veces antes. Comparando días con arranque temprano vs tardío (L–V) la carga del aire de 10:00 a 11:30 es la misma (254 vs 248 kW): no se ve recuperación, pero **no hay temperatura** para comprobar confort; por eso el ahorro neto se limita a 60–90 % y la confianza es media.
- **Luces nocturnas — corrección al doc 07.** La anomalía del piso 2 (~10 kW de noche vs 3–4 kW) es un **promedio de noches muy distintas**: la mayoría de noches las luces están en ≈ 0 kW, pero en otras quedan casi al máximo (el piso 2 llegó a ~28–39 kW toda la noche durante semanas entre fines de abril y junio). **Abril–junio:** 56 de 91 noches con > 20 kW de luces; **julio–setiembre:** 12 de 92 (la anomalía bajó ~90 %). Por eso el caso base usa solo julio–setiembre. La causa no se puede saber con los datos.
- **Chillers.** Los dos trabajan juntos el 89 % de las horas 10–20 h, con suma 172–190 kW y variación horaria de solo ~9 % (194 kW a las 10:00 → 170 kW a las 19:00): modulan poco. No se afirma causa ni se propone ahorro numérico (faltan temperatura y caudal); se incluye la recomendación de instrumentar. Consumen 377 MWh (34 % de lo medido). Mensualmente su nivel varía 164–190 kW.
- **Picos.** Los 6 máximos mensuales de demanda (hasta 676,5 kW = 98,6 % de los 686 kW contratados) ocurrieron cuando uno o ambos chillers arrancaron o se reiniciaron (130–170 kW cada uno vs ~88 kW normales; suma de 251–302 kW vs 176 kW). No generan cargo directo en los recibos, pero cualquier exceso de 686 kW generaría «exceso de potencia» (hoy 0). El 2026-09-10 los dos chillers estuvieron parados unos 25 min a mediodía y reiniciaron juntos (pico del mes: 676,5 kW).
- **Reactiva.** La reactiva medida cuadra con el recibo (medido − 30 % de la energía activa ≈ 70–90 % de lo facturado). El tablero TG-TR2 aporta 88 % de la reactiva medida; los chillers operan con factor de potencia 0,73–0,77, la UMA 1 con 0,47 y la ventilación mecánica tiene ~11 kvar casi constantes con 1,5 kW. Σ(reactiva de los 8 hijos) − (reactiva de TG-TR2) ≈ 51 kvar en horario de tienda: indicio de que el banco existente (el plano rotula 220,8 kvar a 460 V) compensa poco; es una **inferencia**, no una medición del banco.
- **Hora extra desde agosto.** Desde agosto las bombas siguen hasta las 22:00 y el Chiller 1 llega pasadas las 21:30 en 57 % de los días (12 % antes). El aire consume 82 kW en esa hora vs 24 kW en abril–junio.

### Descartado (no se sostiene con los datos)
- **Desbalance de tensión:** 0,29 % promedio (< 0,5 %). **THD de tensión** en «Red normal»: 3,9 % promedio, máx 6,5 % (< 8 %); THD de corriente alto (≈ 23 %) pero sobre cargas de 15–60 kW: sin consecuencia accionable.
- **Consumo de fin de semana:** la tienda abre 7 días; HVAC y luces son prácticamente iguales (TG-TR2: 2 936–3 089 kWh/día por día de la semana). Sin hallazgo.
- **Ventilación mecánica 24 h:** 1,5 kW (6,8 MWh en 6 meses); irrelevante frente a su costo de intervenir. (Bajó de 2,1 a 0,65 kW en jul–ago y volvió a 1,5 kW en setiembre.)
- **Generador:** 0 kWh en el periodo.

## 8. Calidad y límites (se muestran al usuario)
- Cobertura de 82 % (§5); sub-medidores de luces +8 %; reactiva de pinzas descartada; huecos de hasta 258 min.
- Periodo = abril–setiembre (otoño–invierno en Lima): **las cifras anuales no capturan el verano** y pueden subestimar la carga de HVAC.
- La corriente de TG-TR1 no cuadra con su potencia (S < P): se confía en potencia y contadores.
- FX supuesto (S/ 3,50 por US$).
- El precio de la energía subió ×3 desde julio: las cifras en soles dependen del precio que se asuma (`marginalPricePerKwhPENPreSpike` / `Latest`).

## 9. Anonimizado (`--anonymize` → `data/sample/`)
- Todas las magnitudes del CSV (kW, kvar, contadores) y de los recibos (cantidades y montos) se multiplican por un **factor global fijo que no se publica**; las lecturas llevan además ruido multiplicativo determinista y pequeño por punto y minuto (función `hash`, sin semilla aleatoria: la salida es reproducible). Los precios unitarios no cambian, así que coberturas, % y precios son idénticos.
- Todo (hallazgos, resumen, calidad) se recalcula sobre los datos anonimizados, por lo que es coherente entre sí. Cifras de muestra: ahorro base S/ 43 900 (rango 27 900–78 100).
- Sitio «Tienda Demo» (`id: demo`), potencia contratada 597 kW; los nombres de archivo de los recibos son genéricos; `dataQuality` incluye «Datos de muestra anonimizados».
- Verificación automática (`tests/test_sample.py`): no aparece ninguno de los identificadores del cliente (nombre comercial, razón social, N.º de suministro, punto de entrega, proveedor, nombre de la sede) en `data/sample`.

## 10. Estructura del pipeline
```
pipeline/
  build.py          punto de entrada (--anonymize, --phase A|all)
  core.py           carga/limpieza DuckDB + series horarias (numpy)
  export_series.py  hourly, profiles, monthly, topology
  tariff.py         definición de HP/HFP y feriados
  bills.py          parseo de PDF y chequeos aritméticos
  prices.py         precio marginal y precio por kW
  analysis.py       hechos medidos (horario, arranque, etc.)
  findings.py       hallazgos con rangos y textos
  summary.py        summary, quality, meta
  io_utils.py       escritura atómica de JSON
  tests/            pytest (26 pruebas)
```
