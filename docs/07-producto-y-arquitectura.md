# Vatio — producto y arquitectura (fuente de verdad para todos los que construyen)

> **Una frase:** *Vatio es un agente de IA que "lee" el unifilar, el consumo minuto a minuto y los recibos de una tienda, la muestra como un edificio 3D vivo donde se ve quién gasta qué, y le explica a la gerencia —sin jerga— dónde se va la plata y qué hacer para ahorrarla.*

## 0. Hechos del caso (verificados, no inventar otros)

- **La sede es una tienda por departamento (4 pisos), NO una clínica.** El nombre del cliente, el N.º de suministro y los datos del proveedor son confidenciales: viven solo en `data/raw/` (ignorado por git). Dentro de la app/UI y del repo usa el nombre genérico del catálogo (`Tienda piloto`; `Tienda Demo` en la muestra anonimizada).
- Periodo del CSV: **2026-04-01 → 2026-09-30**, 1 lectura/minuto, 4,5 M filas, **18 puntos de medición** (no hay medidor por máquina; ver `shared/catalog.json`).
- Escalas del CSV: `Potencia activa total` está en **MW** para cabeceras/HVAC/transferencia y en **kW** para TD-A1..A4 y TD-FE (campo `rawUnit` del catálogo). Hay 785 claves duplicadas, 41 huecos (el mayor: 258 min) y los sub-medidores por pinza (TD-A*, TD-FE) leen por encima de su tablero padre (≈ **8,3 %** en las luces; corregido tras medirlo, ver `08-datos-y-metodologia.md` §2).
- Árbol eléctrico (validado por correlación): `TR-2 → TG-TR2 → {Chiller 1, Chiller 2, BAHP, BAHS, UMA 1, UMA 2, VM, Sub AA1}` (la suma de los 8 hijos = TG-TR2, corr 0,999). `TR-1 → TG-TR1 → luces P1..P4` y `TR-1 → TTA-TR1 (red normal) → TGE-TR1 → TD-FE`. `Red de emergencia` (generador) = 0 en todo el periodo.
- Horario observado: la iluminación va de ~9:30 a ~22:00 todos los días (sin diferencia fin de semana). el arranque típico del aire era 07:00–08:35 en abril–junio y **desde julio es 08:45–09:00 (Chiller 1) y ~09:35 (Chiller 2)** (corregido tras medirlo, ver `08-datos-y-metodologia.md` §7); ambos trabajan casi planos (85–97 kW) hasta ~20:00–21:00.
- **El CSV explica solo ≈ 82 % de la energía facturada** (cabeceras: TG-TR1 + TG-TR2 + TGE vs. BRG del recibo). Es un hecho a mostrar con honestidad, no a esconder.
- Recibos (6 PDF): potencia contratada 686 kW (HP y HFP); demanda máxima HFP hasta 676,5 kW (98,6 % del contrato); exceso de reactivo inductivo 16 875–26 282 kVArh/mes (≈ S/ 0,8–1,3 mil/mes); cada kW de demanda cuesta ≈ S/ 70–80 al mes entre peaje principal + VAD + potencia (en US$). **El total en US$ de setiembre (~39 k) es ≈ 2,5× el de los otros meses → investigar y documentar.** El IGV se recupera como crédito fiscal: las cifras de ahorro van **sin IGV**.

## 1. Experiencia (lo que ve el jurado)

Pantalla completa oscura, premium. **Un edificio 3D** de 4 pisos + azotea con chillers + patio con transformadores y generador. Cada pieza brilla según su consumo (rampa fría→caliente). Un **reloj** (día típico 0–24 h) reproduce cómo "respira" la tienda: luces que prenden por pisos, chillers que arrancan a las 7:00, flujo de energía animado por los cables. Clic en una pieza → panel con su historia en lenguaje simple. Panel de **hallazgos** ordenados por S/ de ahorro; clic → la cámara vuela al equipo, se resalta y se muestra el gráfico "hoy vs. propuesto". **Chat con el agente** (Vatio) que responde con cifras reales, mueve la cámara y resalta equipos mientras explica. Vista alternativa **Diagrama unifilar** animado. Simulador what-if ("¿y si arranco los chillers 1,5 h más tarde?").

**Criterio del sponsor:** claridad de las recomendaciones para alguien sin conocimientos técnicos → ni "kVArh", ni "factor de potencia", ni "HP/HFP" sin traducir ("hora punta: de 18 a 23 h, cuando la electricidad es más cara"). Siempre: **qué pasa → cuánto cuesta (S/) → qué hacer → cuánta confianza tenemos**.

## 2. Arquitectura y propiedad de carpetas

```
hack-cis/
├─ shared/            types.ts (contrato) · catalog.json (equipos)        ← compartido, cambios ADITIVOS
├─ pipeline/          Python (uv + DuckDB): CSV+PDF → data/processed/*.json  ← DUEÑO: Datos
├─ data/processed/    JSON reales derivados (gitignored)
├─ data/sample/       JSON anonimizados (commiteados) — los genera `pipeline/build.py --anonymize`
├─ server/            Node + Hono (:8787): /api/data/*, /api/simulate, /api/chat (SSE), agente  ← DUEÑO: Servidor
└─ web/               Vite + React 19 + TS + Tailwind 4 + R3F (:5173)
   ├─ src/scene/**    escena 3D                                            ← DUEÑO: Escena
   ├─ src/ui/**       HUD, paneles, chat, unifilar, gráficos               ← DUEÑO: UI
   ├─ src/store.ts, src/theme.ts, src/data/**, src/index.css               ← base compartida (cambios mínimos y aditivos)
```

**Regla de oro:** cada dueño edita SOLO su carpeta. Si necesitas algo de otra, añádelo de forma aditiva al archivo compartido y dilo en tu reporte final. No hagas `git commit`/`git add`/`git push` (lo hace el coordinador). No borres archivos que no creaste.

Puertos: web `5173`, server `8787`. Para no chocar mientras trabajas en paralelo, **arranca tu propia instancia en otro puerto** (`npx vite --port 51xx --strictPort`; server con `PORT=88xx`). La web ya sirve `/api/data/*` directo desde disco (`data/processed` si existe `summary.json`, si no `data/sample`) aunque el servidor no esté arriba (plugin `dataFallback` en `web/vite.config.ts`).

### Datos (contrato en `shared/types.ts`)
`catalog, hourly, profiles, monthly, bills, findings, summary, topology` → `/api/data/<nombre>`. `health` → `{ok, llm, dataset}`. `POST /api/simulate`, `POST /api/chat` (SSE de `ChatEvent`).

## 3. Diseño visual (todos)

Tokens en `web/src/index.css` (`@theme`) y `web/src/theme.ts` (rampa `heat()`, formateadores `fmtPEN/fmtKw/...`). **Úsalos; no inventes colores sueltos.**

- **Mood:** cabina de mando nocturna, vidrio esmerilado, un único color de marca *volt* (`#c8f33c`) para lo importante/ahorro/acciones; verde `--color-save` para dinero ahorrado; rojo/ámbar solo para problemas. Mucho aire, jerarquía clara, **números grandes en `font-mono` (clase `.num`)** y texto en Geist.
- Paneles: clase `.glass` (blur, borde 1 px, radio 18). Máx. 3 niveles tipográficos por panel. Microinteracciones con `framer-motion` (entradas suaves 200–350 ms, números que cuentan, hover con realce). Nada de sombras duras ni gradientes arcoíris; el degradado solo en la rampa de calor y en un halo sutil de marca.
- Resolución objetivo **1440×900** y **1920×1080** (video demo en 16:9). Debe verse bien también a 1280×720. Foco visible, contraste AA, `prefers-reduced-motion` respetado.
- Idioma de la UI: **español (Perú)**, tono cercano y claro. Formato `S/ 12 345`, `kW`, `MWh`. Sin jerga sin traducir.
- Rendimiento: 60 fps en un portátil integrado; `dpr` limitado `[1, 1.75]`, instancing donde haya repetición, sin texturas pesadas.

## 4. Responsabilidades por dueño

### 4.1 Datos — `pipeline/` (Python 3.12+, `uv`, DuckDB)
Entradas: `data/raw/*.csv`, 6 PDF de recibos (usar `pdftotext -layout`), `shared/catalog.json`. Salidas en `data/processed/` (todas las de `shared/types.ts`) + `quality.json` + `meta.json`. Comando: `cd pipeline && uv run build.py` y `uv run build.py --anonymize` (→ `data/sample/`).
1. **Limpieza:** strip de nombres, `rawUnit` → kW, dedupe de claves (promedio), negativos −0 → 0, atípicos (documentar), manejo de huecos (null; no inventar).
2. **Series:** potencia horaria por equipo (media de minutos; null si < 50 % de minutos), `kvar` si aporta; perfiles (día laborable/fin de semana, p10/p90); mensuales (kWh, pico 15-min, HP/HFP).
3. **HP/HFP:** descubrir la definición de hora punta que mejor reproduce el split de los recibos (probar 18–23 L–D, L–V, L–S) y documentarla. Validar energía medida vs. BRG por mes (≈ 82 %).
4. **Recibos:** parsear los 6 PDF → `bills.json` (líneas, demandas, reactivo, totales). **FX** USD→PEN: constante documentada en `meta.json` si el PDF no la trae. Investigar y anotar la anomalía de setiembre.
5. **Precios:** precio marginal del kWh evitado (energía + peajes por kWh + LER + FISE, **sin IGV**), precio por kW de demanda (peaje principal + VAD + potencia US$ por kW), desde las líneas de los recibos.
6. **Hallazgos (`findings.json`)** con fórmula reproducible y rango low/base/high (lo conservador gana: si dudas, baja `base` y `confidence`). Candidatos mínimos (verifica cada uno con datos; descarta lo que no se sostenga):
   a. arranque anticipado de chillers/UMAs vs. apertura (energía antes de las 10:00 y ahorro de arrancar 1/1,5/2 h más tarde);
   b. chillers casi planos todo el día / dos chillers a la vez (¿se modula o no? no sobre-afirmar sin temperatura exterior);
   c. pico de demanda en hora punta y costo por kW; ahorro de escalonar o bajar X kW;
   d. carga nocturna/cerrado (por equipo; la anomalía del piso 2 con ~10 kW de noche vs 3–4 en otros pisos resultó ser un promedio de noches muy distintas, ver `08-datos-y-metodologia.md` §7);
   e. cierre de iluminación (22:00) vs. HVAC (≈20:00–21:00) y encendido (~9:30) vs. apertura;
   f. exceso de reactivo: costo anual y qué punto tiene peor kVAr/kW (banco de condensadores; supuesto de inversión explícito);
   g. anomalía del recibo de setiembre (si se confirma);
   h. brecha del 18 % (cobertura) → recomendar ampliar la medición;
   i. cualquier otro que los datos muestren (ventilación 24 h, desbalance de voltaje, THD en `Red normal` si es relevante).
7. **`summary.json`** (KPIs de portada), **`topology.json`** (nodos con `level` para dibujar el unifilar, aristas padre→hijo; incluye el generador conectado a `tta-emergency`), **`quality.json`** (huecos, duplicados, escalas, brecha 82 %, lecturas sospechosas).
8. **Anonimizado (`--anonymize` → `data/sample/`):** nombre "Tienda Demo", sin N.º de suministro/BRG, magnitudes multiplicadas por un factor global fijo (no se publica) y ruido determinista pequeño. Es lo único con datos que va al repo MIT.
9. Redacta los textos de `findings` en español claro para un gerente (ver §1). Tests de cordura (`uv run pytest` o asserts en `build.py`): suma de hijos HVAC ≈ TG-TR2, kWh del mes ≈ Δ de contadores, etc.
10. Documenta metodología y supuestos en `docs/08-datos-y-metodologia.md`.

### 4.2 Servidor y agente — `server/` (Node 22+, TypeScript, Hono, `@anthropic-ai/sdk`)
- Sirve `/api/data/*` (mismo origen de datos que el fallback de Vite: `data/processed` → `data/sample`, override con `VATIO_DATA_DIR`), `/api/health`, `/api/simulate`, `/api/chat` (SSE). CORS abierto en dev.
- **Agente (bucle de herramientas con streaming)**. Modelo por `VATIO_MODEL`. Proveedor: **Amazon Bedrock** (`VATIO_PROVIDER=bedrock` + `AWS_BEARER_TOKEN_BEDROCK`; por defecto Haiku 4.5, la opción del equipo) o la **API directa** (`ANTHROPIC_API_KEY`; por defecto `claude-sonnet-5-5`); ver `server/.env.example`; prompt caching en system+tools; máx. 14 rondas por respuesta (`MAX_AGENT_TURNS`) y 45 s de espera en chat (50 s en voz). Herramientas (JSON Schema, todas leen del dataset cargado en memoria): `get_installation` (unifilar: transformadores, tableros, jerarquía, ratings), `get_summary`, `get_equipment` (consumo, % del total, costo, perfil típico, hijos), `get_profile` (24 h por equipo y tipo de día), `compare_equipment`, `get_bill` (mes o todos), `list_findings` / `get_finding`, `simulate_saving` (usa la misma lógica que `/api/simulate`), `query_period` (kWh/kW medio/pico por equipo y rango de fechas/horas), y herramientas de UI que emiten `ChatEvent{type:'ui'}`: `focus_equipment`, `highlight_equipment`, `open_finding`, `set_hour` (lista del diseño inicial; hoy el agente tiene 28 herramientas en el chat y 29 en voz —entre otras `inspect_circuit`, `compare_months`, `forecast_month`, `show_chart`, `find_readings`, `go_to_zone`, `show_overview`, `set_view`, `play_clock` y, solo en voz, `show_figures`—, ver `server/src/agent/tools.ts` y `server/README.md`). Cada `tool_start` lleva un `label` en español legible.
- **System prompt** (en español): eres Vatio, asesor de eficiencia para la gerencia general; **explica sin jerga**, siempre cifras reales de las herramientas (nunca inventes), formato "qué pasa → cuánto cuesta (S/) → qué hacer → qué tan seguro estamos", respuestas cortas (≤ 120 palabras salvo que pidan detalle), traduce términos técnicos, admite límites de los datos (82 % de cobertura, interpretaciones de rótulos), no prometas ahorros sin rango, ofrece 2–3 preguntas de seguimiento (`suggestions`). Usa herramientas de UI para *mostrar* mientras explica.
- **Modo offline** (sin clave o sin red; `llm: 'offline'` en `/api/health`): planificador determinista por intención (palabras clave + equipo mencionado) que llama las MISMAS herramientas y redacta con plantillas en español con cifras reales; debe cubrir ≥ 12 preguntas típicas ("¿dónde se va la plata?", "¿qué consume más?", "¿qué pasa de noche?", "¿cómo ahorro más rápido?", "explícame el chiller 1", "¿qué es la hora punta?", "¿y si prendo los chillers más tarde?"…), emitir `ui` y `suggestions`, y hacer streaming con ritmo natural (token a token con pequeños retardos). Es el respaldo que garantiza la demo sin internet.
- `/api/simulate`: implementa `SimActionId` sobre los datos horarios reales (energía evitada × precio marginal; demanda evitada × precio/kW; supuestos devueltos en el resultado).
- Calidad: `npm run typecheck`, tests con `node:test` del simulador y del planificador offline, manejo de errores/timeouts, `.env.example`.

### 4.3 Escena 3D — `web/src/scene/**` (React Three Fiber + drei + postprocessing)
Exporta `<Scene />` (ya montado en `App.tsx`, a pantalla completa, debajo del HUD). Lee `useUI()` (`hour`, `dayType`, `metric`, `selectedId`, `hoveredId`, `highlightIds`, `cameraRequest`, `view`) y `useDataset()` (`byId`, `profiles`, `hourly`, `summary`). Escribe `select()`/`hover()`/`flyTo()`.
- **Edificio** estilizado y arquitectónico (no cajas genéricas): losas de 4 pisos con vidrio/estructura, núcleo de escaleras, fachada con retícula, azotea con sala de máquinas, **2 chillers** (con ventiladores que giran según su kW), UMAs, bombas; **patio** con 2 transformadores, celda MT, generador, poste/entrada de red; pequeño entorno (suelo con grilla sutil, algunos volúmenes vecinos apagados, árboles minimalistas). Escala y proporciones creíbles.
- **Datos → visual:** cada equipo/piso brilla según `kW(hour)` interpolado del perfil (`profiles[id][dayType]`) con `heatHex`; en `metric='cost'` usa `kW × precio marginal`. Pisos: la iluminación se ve (luminarias que prenden, losa emisiva). Leyenda de la rampa (la dibuja la UI, tú expones nada más los colores).
- **Flujo de energía:** cables/tuberías de la red → celda → TR → tableros → pisos/equipos con partículas o dashes animados (velocidad/brillo ∝ kW); el generador y `tta-emergency` apagados (0 kW) con un halo tenue.
- **Interacción:** hover (contorno + etiqueta flotante con nombre y kW actual), clic (selecciona; cámara suave hacia el equipo), `cameraRequest` (vuela a `equipmentId` o a zonas: `building`, `roof`, `yard`, `floor-1..4`; tweening con easing), resaltado de `highlightIds` (pulso volt + atenuar el resto), cámara orbital con amortiguación y límites, **intro cinematográfica** de ~3 s al cargar.
- **Atmósfera:** el cielo/luz ambiente cambia con `hour` (noche azul profundo ↔ día claro) sin perder contraste; bloom selectivo (emisivos), niebla sutil, reflejos suaves en el suelo, tone mapping filmico. Cuando `view==='unifilar'` la escena se difumina/oscurece detrás del diagrama (la UI lo dibuja encima).
- Rendimiento: ver §3. Loader mínimo si algo tarda. Sin assets externos pesados (todo procedural o ≤ 1 MB inline).

### 4.4 UI — `web/src/ui/**` (React + Tailwind + framer-motion)
> **Superada en parte por `10-simplificacion-y-flujo-mvp.md`** (2026-12-02): esta es la especificación de la primera versión de la UI. La interfaz actual se simplificó (≤ 3 cifras por panel, detalle plegado, selector Potencia/Costo, velocidades, tipo de día y simulador solo con `?advanced=1`). Ante cualquier diferencia, manda `docs/10`.

Exporta `<Hud />` (overlay a pantalla completa con `pointer-events-none` en el contenedor y `pointer-events-auto` en los paneles). Sin usar la escena directamente: solo `useUI()` / `useDataset()`.
- **Barra superior:** marca (rayo en cuadrado redondeado, wordmark "Vatio"), chip de sede/periodo, selector de vista (`Edificio 3D | Diagrama unifilar`), selector de métrica (`Potencia | Costo`), botón "Pregúntale a Vatio", badge "datos de muestra" cuando `dataset==='sample'`.
- **Panel izquierdo "Resumen":** cifra héroe (gasto mensual medio), ahorro detectado/año en rango (animado), dónde se va la energía (barra/donut HVAC·Luces·Emergencia), % de energía con la tienda cerrada, medidor de demanda (máx. vs. contratada), nota de honestidad sobre el 82 %.
- **Hallazgos:** lista ordenada (rank, título, S/ ahorro, esfuerzo, confianza). Detalle del hallazgo: explicación, gráfico `hourly-profile` (hoy vs. propuesto, franja resaltada) hecho a mano en SVG, evidencias, acciones paso a paso, supuestos plegables, botones "Ver en el edificio" (`highlight` + `flyTo`) y "Preguntar a Vatio". Mini-simulador (sliders → `/api/simulate`).
- **Panel derecho "Equipo"** al seleccionar: nombre/descripción, kW ahora (a la hora del reloj) con medidor, sparkline del día con cursor, kWh y costo del periodo, % del total, hallazgos relacionados, estado (Encendido/En espera/Apagado).
- **Dock inferior (reloj):** play/pausa, velocidad, scrubber 0–24 h con área apilada de la carga total al fondo, píldora Abierto/Cerrado según horario, toggle Lun–Vie / Sáb–Dom. Atajos: `Espacio`, `Esc`, `/`.
- **Chat:** cajón derecho; streaming de `ChatEvent` (texto, chips de herramientas "Consultando…", `ui` → acciones del store, `suggestions`), render mínimo de markdown (negritas, listas), estado vacío con 3–4 preguntas sugeridas, cancelar, errores amables. Cliente SSE en `web/src/ui/chat/`.
- **Vista unifilar:** SVG responsivo y bello (nodos por `level`, tubos con flujo animado ∝ kW, color por consumo, clic = selecciona).
- Estados de carga/error elegantes (si el servidor está caído, mensaje amable + datos igual). Todo con los tokens.

## 5. Criterios de "terminado"
- `npm run dev` (raíz) levanta server + web sin errores; `npm run build -w web` y `npm run typecheck -w server` pasan.
- El flujo de la demo de 60 s funciona de punta a punta: intro 3D → reloj → clic en chiller → hallazgo #1 → pregunta al agente → simulación.
- Sin datos confidenciales en archivos versionados (`data/raw`, `data/processed` ignorados; `data/sample` anonimizado).
