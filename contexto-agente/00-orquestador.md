# 00 · Orquestador — léeme primero

> **Qué es esta carpeta:** el contexto mínimo para que un agente entienda **Vatio** (este repo), lo levante, sepa de dónde sale cada dato y actualice una pieza **sin leer todo el código**.
> **Qué es este archivo:** el índice maestro. Con solo este archivo ya puedes orientarte; los otros tres profundizan.
> **Verificado contra el repo el 2026-12-02** (rama `main`, commit `a9302fe`). Lo que no pude comprobar está marcado como tal.
> **Ojo, el repo se movió mientras escribía esto:** a las 10:15 aparecieron, sin commitear y sin que yo los creara, `vercel.json`, `.vercelignore` y `api/index.ts` (despliegue en Vercel); y `.gitignore` ganó la línea `.vercel`. Están recogidos en §3, §4 (D38), §7 y §8.
> **Docs corregidos:** los desajustes entre documentación y código que se detectaron se arreglaron el mismo día (14 de 16; ver `03` §4). Por eso ya puedes fiarte de `AGENTS.md`, `README.md` y `docs/01·07·08·09·10`, salvo lo marcado ⏳.

| Archivo | Responde a… | Léelo cuando… |
|---|---|---|
| **`00-orquestador.md`** (este) | ¿Qué es esto, cómo lo arranco, qué se decidió, a qué archivo voy? | siempre, primero |
| [`01-mapa-frontend.md`](01-mapa-frontend.md) | ¿Qué archivos forman la vista 3D, el unifilar, el dashboard (HUD) y el BI? ¿Qué rompo si edito X? | tocas `web/` |
| [`02-mapa-datos.md`](02-mapa-datos.md) | ¿Qué se lee, qué script lo limpia/agrega/combina, qué JSON sale y quién lo pinta? | tocas `pipeline/`, `data/` o cifras |
| [`03-mapa-documentacion.md`](03-mapa-documentacion.md) | ¿Qué doc justifica cada decisión? ¿Cuál manda? ¿Cuáles están desactualizados? | dudas el porqué, o un doc contradice al código |

---

## 1. En 30 segundos

- **Vatio** = prototipo web de **HACK[CIS] UNI 2026 · Track IA & Energía** (reto «Agente de Eficiencia Energética» del sponsor **Zeia**). Un agente de IA lee el **diagrama unifilar**, el **consumo minuto a minuto (CSV, 6 meses)** y los **recibos de luz** de una tienda por departamento, la muestra como un **edificio 3D vivo** y le explica a la **gerencia, sin jerga, dónde se va la plata y qué hacer para ahorrar**.
- **Criterio del sponsor (manda sobre casi todo):** *claridad de las recomendaciones para alguien sin conocimientos técnicos.*
- **Stack:** `pipeline/` Python 3.12 + DuckDB + numpy (CSV/PDF → JSON) · `server/` Node 22 + Hono + zod + SDK de Anthropic/Bedrock (API, simulador, agente) · `web/` React 19 + Vite 8 + three/R3F + zustand + Tailwind 4 · `shared/` contrato TypeScript.
- **Piezas:** edificio 3D · unifilar animado · HUD (Resumen, Recomendaciones, Equipo, Reloj) · chat con el agente · modo voz (Sol) · tablero BI (`/bi`) · simulador *what-if*.
- **Idioma:** documentación, UI y comunicación en **español** (con tildes); identificadores de código en inglés.
- **Plazo de entrega:** mié **2 dic 2026, 16:00 hora de Lima** (repo + video ≤ 1 min + PDF ≤ 7 láminas). Solo cuentan commits dentro de la ventana. La fecha de hoy en esta sesión es **2026-12-02**.

---

## 2. Orden de lectura recomendado

1. Este archivo (§3 mapa del repo, §6 enrutador de tareas).
2. El mapa que corresponda a tu tarea (§6 te dice cuál).
3. Solo si hace falta el *porqué*: `03-mapa-documentacion.md` §3 te da el doc exacto de cada decisión.
4. Antes de confiar en cualquier doc de `docs/`: `03-mapa-documentacion.md` §4 (deriva conocida).

---

## 3. Mapa del repo (una línea por carpeta)

```
cis-hack/
├─ AGENTS.md                  Reglas para agentes + índice del proyecto (leer; actualizado el 2026-12-02 y ya apunta a esta carpeta)
├─ README.md                  Qué es Vatio y cómo correrlo (cara pública del repo)
├─ package.json               Workspaces npm: web + server. Scripts: dev, dev:sample, data, data:sample, test, typecheck, build
├─ contexto-agente/           ← ESTA carpeta (mapas para agentes)
│
├─ shared/                    CONTRATO entre capas. Cambios solo ADITIVOS.
│   ├─ types.ts               catálogo, series, recibos, hallazgos, resumen, topología, simulador, chat (SSE), UiAction
│   ├─ catalog.json           23 equipos (18 medidos): ÚNICA fuente de ids, árbol eléctrico y zonas
│   ├─ findingCopy.ts         texto en lenguaje llano de cada recomendación (sobrescribe al pipeline)
│   ├─ bi.ts · voice.ts · speech.ts   contratos del BI, de la voz y texto→frases habladas
│
├─ pipeline/                  Python: CSV + PDF → JSON.  → 02-mapa-datos.md §2
├─ data/
│   ├─ raw/                   originales CONFIDENCIALES (git los ignora)
│   ├─ processed/             JSON reales generados (git los ignora)
│   └─ sample/                JSON ANONIMIZADOS (sí se versionan; los usan tests, láminas y video)
│
├─ server/                    Node + Hono :8787.
│   ├─ src/app.ts             rutas /api/* y selección de proveedor de IA
│   ├─ src/dataset.ts         carga los 8 JSON, aplica plainFinding, cachea por mtime
│   ├─ src/simulate.ts        6 simulaciones what-if
│   ├─ src/agent/             tools.ts (21 herramientas) · live.ts (Claude) · offline.ts (sin modelo) · prompt.ts
│   ├─ src/bi/                charts.ts · planner.ts (IA) · rules.ts (respaldo) · routes.ts
│   ├─ src/voice/             sol.ts · routes.ts · limits.ts
│   ├─ src/spend.ts           tope de gasto de IA
│   └─ test/                  node:test (usa data/sample/)
│
├─ web/                       Vite + React :5173.  → 01-mapa-frontend.md
│   ├─ src/scene/             VISTA 3D
│   ├─ src/ui/unifilar/       DIAGRAMA unifilar
│   ├─ src/ui/hud/ + Hud.tsx  DASHBOARD (HUD): Resumen · Recomendaciones · Equipo · Reloj
│   ├─ src/bi/                DASHBOARD de BI (ruta /bi)
│   ├─ src/ui/chat/           chat con el agente
│   ├─ src/voice/             modo conversación (mascota)
│   └─ src/{store.ts,theme.ts,data/}   estado UI, paleta/formatos, carga de datos
│
├─ docs/                      11 documentos numerados + entrega/ (láminas HTML/PDF).  → 03-mapa-documentacion.md
├─ sources/                   snapshots de las páginas oficiales (evidencia; NO editar)
├─ scripts/shot.sh            captura una URL a PNG con Chromium headless
│
└─ (NUEVO, sin commitear) despliegue en Vercel — ver §7
    ├─ vercel.json            build de la web (`web/dist`) + reescritura de /api/* hacia la función
    ├─ api/index.ts           función serverless: `export default createApp()` (la MISMA app Hono de server/)
    └─ .vercelignore          excluye data/raw, data/processed, .env*, .gasto/.voz.json, pipeline, docs, sources
```

**Cómo viaja un dato** (detalle en `02`): `data/raw` → `pipeline/` → `data/processed|sample/*.json` → `server/src/dataset.ts` → `GET /api/data/<nombre>` → `web/src/data/useDataset.ts` (zustand) → vistas. El agente y el simulador leen **los mismos JSON** en el servidor.

---

## 4. Decisiones tomadas (con su razón)

> Cada una tiene su rastro de documentos y código en `03-mapa-documentacion.md` §3 (mismo ID). **No las reabras sin motivo**: están ligadas al criterio del sponsor.

### Producto y experiencia
- **D1** Producto = agente + edificio 3D vivo + unifilar, para una gerencia **sin** formación técnica. *(El jurado y el sponsor califican claridad.)*
- **D2** **Claridad antes que cantidad:** ≤ 3 cifras por panel, jerga traducida, un botón principal, el detalle tras un único plegable (`Disclosure`). *(La v1 mostraba ≈ 40 cifras a la vez.)*
- **D3** Cada recomendación: **qué pasa → cuánto ahorra (S/ al año) → qué hacer (≤ 3 pasos) → qué tan seguros estamos**.
- **D4** **Un solo texto llano por recomendación**, sobrescrito por `id` en `shared/findingCopy.ts`, tanto en web como en servidor. *(Lista, panel de equipo y chat llaman igual a cada recomendación.)*
- **D5** Controles extra (métrica, velocidad, tipo de día, simulador) solo con `?advanced=1`.
- **D6** Demo guiada `?demo=1` (~55 s) para grabar el video sin depender del pulso.
- **D7** La **voz es opcional**: sin clave de Sol, sin saldo o sin micrófono, todo sigue por escrito con la misma coreografía.
- **D8** BI = módulo **separado** (`/bi`), quitable con una línea; **la IA nunca escribe código ni consultas**, solo llena un `BiChartSpec` que el servidor valida (zod); sin IA, reglas.
- **D9** Estética de cabina nocturna; **un solo color de marca** *volt* (`#c8f33c`) = ahorro/acción; rojo/ámbar = problema; azul frío = información.

### Arquitectura
- **D10** Monorepo con contrato en `shared/`; cambios **aditivos** (campos opcionales nuevos).
- **D11** Datos **precalculados** en JSON; la web puede leerlos de disco aunque el servidor esté apagado (plugin `dataFallback` de Vite).
- **D12** Prioridad de datos: `VATIO_DATA_DIR` → `data/processed` → `data/sample`; `summary.json` se escribe **último y atómico**; el servidor recarga por su `mtime`.
- **D13** `shared/catalog.json` es la **única** fuente de ids, nombres y árbol; `zone` es ubicación referencial de la maqueta (no son planos).
- **D14** La escena 3D se anima con el **día típico** (`profiles.json`), no con la serie horaria completa.
- **D15** El unifilar se **deriva** de `parentId` del catálogo (+ una arista extra generador→TGE).

### Agente e IA
- **D16** Agente con **herramientas validadas con zod** (10 de datos + 9 de interfaz), hasta 8 rondas, prompt con caché.
- **D17** **Modo sin conexión determinista** con las mismas herramientas: garantiza la demo sin internet (`/api/health` → `llm:'offline'`).
- **D18** IA = **Claude en Amazon Bedrock** (Haiku 4.5 probado) o API directa; **tope de gasto** `VATIO_LIMITE_USD` compartido por chat y BI; al alcanzarlo todo pasa a offline al instante.
- **D19** Si la IA falla **antes** de emitir texto → 30 s en modo offline; si ya habló → evento `error`.
- **D20** El agente **solo usa cifras que devuelven sus herramientas**; no inventa montos, rangos, fechas ni equipos; nunca muestra números de suministro.
- **D21** Simulador *what-if* sobre los datos reales; siempre devuelve sus **supuestos**.
- **D22** En voz: frase corta primero, ≤ 4 frases, las acciones de pantalla se ejecutan al terminar la frase anterior, una sola tarjeta de 1–3 cifras.

### Datos y metodología
- **D23** Cifras **sin IGV** (se recupera como crédito fiscal).
- **D24** Ahorros como **rango** low/base/high; *lo conservador gana*; fórmula reproducible (`calc`).
- **D25** Anualización: energía = patrón reciente (jul–set) × 365; recibo = mensual × 12. El periodo (abr–set) **no incluye verano**.
- **D26** Tipo de cambio supuesto **S/ 3,50 por US$** (el recibo no lo trae).
- **D27** Hora punta = **18–23 h, lun–sáb, sin feriados** (la que mejor reproduce el reparto HP/HFP de los recibos).
- **D28** La **cobertura ≈ 82 %** (lo medido vs. lo facturado) se **muestra**, no se esconde; se convierte en hallazgo (`coverage-gap`).
- **D29** Se confía en `tg-tr1` sobre sus sub-medidores de luces (leen ~8 % de más): kWh de luces × 0,923.
- **D30** Los huecos **no se inventan**: hora con < 30 min de lectura = `null`; solo los *totales* se completan con el promedio del mismo mes/tipo de día/hora.
- **D31** Horario de la tienda **inferido** de la curva de luces (10:00–22:00).
- **D32** Precio marginal por kWh evitado = generación + peajes AD15/AD6 + LER + FISE (sin FOSE).
- **D33** El hallazgo de **precio de la energía** (`energy-price-spike`) **no se suma** al ahorro total: depende de negociar.
- **D34** Se descartaron por no accionables: desbalance de tensión, THD, consumo de fin de semana, ventilación 24 h, generador.
- **D35** **Anonimizado:** magnitudes × 0,87 + ruido ±1,5 % determinista; todo se recalcula; solo `data/sample/` se versiona.

### Proceso y despliegue
- **D36** Confidencialidad de `data/raw/` y `data/processed/`; secretos solo en `server/.env`.
- **D37** MIT; plazo 2 dic 16:00 Lima; **prototipo de punta a punta > funciones extra** (25 pts y primer desempate).
- **D38** *(nuevo, sin commitear; documentado solo en `AGENTS.md` «Estado del prototipo», sin doc propio en `docs/`; el código es la fuente)* **En producción solo viaja `data/sample/`** (anonimizada) y la API corre como **una función de Vercel que reutiliza la misma app Hono** (`api/index.ts` → `server/src/app.ts`). `.vercelignore` existe porque la CLI de Vercel **no respeta `.gitignore`**.

---

## 5. Reglas inviolables (si las rompes, algo grave pasa)

1. **Nunca** commitear ni pegar en prompts/issues/capturas nada de `data/raw/`, `data/processed/`, `server/.env`, `server/.gasto.json`, `server/.voz.json`. Antes de cada commit: `git status` y confirma que no aparezca nada de eso.
2. **No** pongas en archivos versionados el nombre del cliente, su sede, números de suministro ni identificadores del plano original (el test `pipeline/tests/test_sample.py` vigila `data/sample/`, no el resto del repo). Usa «Tienda piloto» / «Tienda Demo».
3. **`shared/types.ts`, `bi.ts`, `voice.ts`: solo cambios aditivos.** Quitar o renombrar un campo rompe web, servidor y pipeline a la vez.
4. **Una recomendación nueva** toca cuatro sitios (pipeline, `findingCopy.ts`, `simSpecFor` en `hud/model.ts`, tests): ver `02` §2.2.
5. **Cada `id` de equipo nuevo** necesita `PARTS` en `web/src/scene/layout.ts`, objeto 3D, nombre llano en `ui/plainNames.ts` y regenerar datos: ver `01` §5.
6. **No inventes cifras** en UI, docs ni láminas: salen de `data/sample/` o de las herramientas del agente.
7. Zona horaria: **hora de Lima (UTC−5)** en datos, plazos y simulador.
8. No toques `sources/` (evidencia). Si la web oficial cambia, añade un snapshot nuevo con fecha.
9. **No hagas `git commit`/`push` salvo que la persona te lo pida.** Como el plazo exige commits dentro de la ventana (hasta el 2 dic 16:00 Lima), si dejas cambios sin commitear **avísale**.

---

## 6. Enrutador de tareas — «si te piden X, ve a Y»

| Te piden… | Mapa | Archivos de partida | No toques |
|---|---|---|---|
| Cambiar la **vista 3D** (colores, cámara, equipos) | `01` §2.1 | `web/src/scene/**` | `ui/**` (la escena no lo importa) |
| Cambiar el **diagrama unifilar** | `01` §2.2 | `web/src/ui/unifilar/**`, `ui/plainNames.ts` | `scene/**` |
| Cambiar un panel del **dashboard HUD** (Resumen, Recomendaciones, Equipo, Reloj) | `01` §2.3 | `web/src/ui/hud/<panel>.tsx` | `kit.tsx`/`model.ts` sin mirar §3 de `01` (los usan BI y voz) |
| Cambiar el **tablero BI** | `01` §2.4 | `web/src/bi/**`, `shared/bi.ts`, `server/src/bi/**` | HUD |
| Cambiar **el texto** de una recomendación | `02` §5 (trampa 1) | `shared/findingCopy.ts` | `pipeline/findings.py` |
| Cambiar **una cifra / regla** de ahorro | `02` §2 y §5 | `pipeline/findings.py`, `analysis.py`, `prices.py` | la UI |
| Añadir/mover un **equipo** | `01` §5 + `02` §6 | `shared/catalog.json` → `scene/layout.ts` → `plainNames.ts` → regenerar | — |
| Llegó **data nueva** | `02` §6 | `data/raw/` → `npm run data` y `npm run data:sample` | — |
| Cambiar **qué hace o dice el agente** | `03` §5 | `server/src/agent/prompt.ts`, `tools.ts` | la UI |
| Cambiar el **simulador** | `02` §4 | `server/src/simulate.ts`, `web/src/ui/hud/Simulator.tsx`, `hud/model.ts::simSpecFor` | — |
| Tocar la **voz** | `01` §2.5 + `docs/11` | `web/src/voice/**`, `server/src/voice/**`, `shared/voice.ts` | HUD |
| Configurar **IA, voz o topes de gasto** | este archivo §7 | `server/.env.example` → `server/.env` | **no commitear `.env`** |
| **Desplegar** / tocar Vercel | este archivo §7 (D38) | `vercel.json`, `api/index.ts`, `.vercelignore` | no subir `data/raw` ni `processed` (la CLI de Vercel ignora `.gitignore`) |
| Preparar **video / pitch / láminas** | `03` §5 | `docs/09`, `docs/entrega/laminas.html`, `?demo=1` | datos reales en capturas |
| «¿Por qué se hizo así?» | `03` §3 | el doc del `D#` correspondiente | — |
| Un doc **no coincide** con el código | `03` §4 | el código manda; corrige el doc | — |

---

## 7. Arranque rápido

**Requisitos:** Node ≥ 22. Para regenerar datos: `uv` + Python ≥ 3.12 + `pdftotext` (poppler) **y** los originales en `data/raw/`. Para solo correr la app, **no** hace falta Python ni `raw/`: `data/sample/` ya está versionada.

```bash
npm install
npm run dev:sample        # RECOMENDADO para trabajar/capturar: server :8787 + web :5173 con datos anonimizados
npm run dev               # igual, pero usa data/processed si existe (datos reales)
npm run dev -w web        # solo la web (datos desde disco; sin chat, simulador, BI ni voz)
npm test                  # server (node:test) + pipeline (pytest)
npm run typecheck         # tsc del servidor + tsc/vite build de la web
npm run data:sample       # regenerar data/sample/ (necesita data/raw/)
```

Abre `http://localhost:5173` (edificio 3D), `…/?demo=1` (recorrido automático), `…/?view=unifilar`, `…/bi` (tablero). Parámetros de URL completos: `01` §0.

**IA en vivo** (opcional; sin nada de esto funciona en modo sin conexión): `cp server/.env.example server/.env` y completar **una** opción:
- *Bedrock (la del equipo):* `VATIO_PROVIDER=bedrock`, `AWS_BEARER_TOKEN_BEDROCK=…`, `AWS_REGION=us-east-1`, `VATIO_MODEL=us.anthropic.claude-haiku-4-5-20251001-v1:0`.
- *API directa:* quitar `VATIO_PROVIDER` y poner `ANTHROPIC_API_KEY` (modelo por defecto `claude-sonnet-5-5`).
- `VATIO_LIMITE_USD` = tope de gasto (acumulado en `server/.gasto.json`; se consulta en `GET /api/gasto`). `VATIO_OFFLINE=1` fuerza el modo sin conexión.
- *Voz:* `SOL_API_KEY=…` (`VATIO_VOZ=0` la apaga).

**Superficie HTTP del servidor** (`server/src/app.ts`, `bi/routes.ts`, `voice/routes.ts`):

| Ruta | Para qué |
|---|---|
| `GET /api/health` | `{ ok, llm: 'anthropic'\|'offline', dataset: 'processed'\|'sample', voice }` |
| `GET /api/gasto` | gasto de IA acumulado, tope, modelo y uso de voz |
| `GET /api/data/{catalog,hourly,profiles,monthly,bills,findings,summary,topology}` | los 8 JSON (`quality`/`meta` **no** se sirven) |
| `POST /api/simulate` | escenario *what-if* → `SimResult` |
| `POST /api/chat` | SSE de `ChatEvent` (texto, herramientas, acciones de UI, sugerencias) |
| `POST /api/bi/chart` · `GET /api/bi/health` | gráficos del BI |
| `GET /api/voice/status` · `POST /api/voice/speak` · `POST /api/voice/transcription-session` | voz (Sol) |

Puertos: web `5173`, servidor `8787`. Vite hace proxy de `/api` al servidor (`VATIO_API` lo cambia).

**Despliegue en Vercel (D38; archivos nuevos, sin commitear; no lo ejecuté ni lo probé):**
- `vercel.json`: `buildCommand: npm run build -w web`, `outputDirectory: web/dist`; la función `api/index.ts` (`maxDuration: 60`, `includeFiles: data/sample/**`); reescrituras `/api/:path*` → `/api/index` y todo lo demás → `/index.html` (SPA; por eso `/bi` funciona).
- `api/index.ts` es una sola línea útil: `export default createApp()`. En local sigue mandando `server/src/index.ts`.
- **Qué implica (verificado leyendo el código):**
  - Producción = datos **anonimizados** (`data/sample`), nunca `processed`. Coherente con D35/D36.
  - `server/src/spend.ts` y `voice/limits.ts` **tragan los errores de escritura**, así que no se rompen con un disco de solo lectura; pero entonces el **acumulado vive solo en la memoria de cada instancia**: el tope `VATIO_LIMITE_USD` y los topes de voz **no son un límite global fiable en Vercel** (se reinician en cada arranque en frío y cada instancia cuenta aparte; `docs/11 §7` ya avisa de lo de «por instancia»). Si el gasto de IA importa, ponerle además un límite en Bedrock/AWS Budgets.
  - Las variables (`VATIO_PROVIDER`, `AWS_BEARER_TOKEN_BEDROCK`, `SOL_API_KEY`…) deben configurarse en Vercel; **no** viajan en el repo (`.env*` está excluido).
  - **No verificado:** que `includeFiles` deje `data/sample/` en la ruta que espera `server/src/dataset.ts` (`../../data/` relativo a `server/src/`), ni el comportamiento del streaming SSE de `/api/chat` en una función de 60 s.
  - `.vercelignore` no excluye `contexto-agente/` (son solo `.md`, inofensivo; añádelo si no quieres subirlos).

---

## 8. Estado actual y pendientes (2026-12-02)

**Hecho y verificado en el código:** pipeline completo (7 hallazgos), servidor (datos, simulador, agente en vivo y sin conexión, BI, voz, topes), web (3D, HUD simplificado, unifilar, chat, voz, BI, demo `?demo=1`), láminas (`docs/entrega/laminas.pdf`), 4 commits en `main` con el árbol limpio al iniciar esta tarea.

**Pendiente según `AGENTS.md`/`docs`** (no re-verificado por mí salvo lo indicado):
- Grabar y subir el **video** (≤ 1 min); subir PDF y repo en `hackcis.lat/equipos/mi-equipo` **antes del mié 2 dic 16:00**.
- **Hay cambios sin commitear:** `contexto-agente/` (estos mapas); los 3 archivos de despliegue de Vercel (`vercel.json`, `.vercelignore`, `api/`); `.gitignore` (línea `.vercel`) y `package.json` (se añadió `"type": "module"`; no lo verifiqué, pero parece parte del mismo despliegue); y la corrección de documentación del 2026-12-02 (`AGENTS.md`, `README.md`, `server/README.md`, `docs/01`, `07`, `08`, `09`, `10`). Si deben contar para la entrega, hay que commitearlos **antes del plazo** (`git status` para confirmar; revisar que no entre nada de `data/raw/`).
- Verificar el **despliegue en Vercel** (D38): que cargue `/`, `/bi`, `/api/health`, que `data/sample` esté en la función y que el chat funcione en modo sin conexión y con IA.
- Confirmar modelos de Bedrock **Sonnet 5.5 y Opus 5.5** (`.env.example` los marca «falta confirmar»).
- Ensayar el **chat escrito y el BI** con el modelo real (los tests usan clientes simulados). El modo voz sí se probó con Haiku 4.5 real (`docs/11 §5`).
- Probar la voz con **micrófono físico** y en otros navegadores (solo verificado en Chrome con micrófono simulado).
- Grabar el video con Chrome normal y revisarlo (el recorrido se comprobó con capturas, no en tiempo real con GPU: `docs/10 §6`).

**Mes como eje común (2026-12-02, sin commitear):** `selectMonth()` cambia el mes de todo el producto (3D, unifilar, reloj, chat, voz y tablero `/bi`) y lo enlaza con el recibo de ese mes; ver `01` §2.5b y `02` §3b, `docs/10` §7. Archivos nuevos: `shared/months.ts`, `web/src/nav.ts`, `web/src/bi/{MonthStrip,MonthStory,buildingLink}.tsx`, `web/src/bi/bi.css`, `server/test/months.test.ts`. Láminas: la 4 muestra el mes (`docs/entrega/img/mes.jpg`).

**Limitaciones de producto declaradas:** sin interrupción por voz mientras Vatio habla; cifras anuales sin verano; cobertura del 82 %; FX supuesto; rótulos del unifilar interpretados (p. ej. BAHP/BAHS = bombas de agua helada).

**Deriva docs↔código:** 16 puntos comprobados en `03` §4; 14 corregidos el 2026-12-02. Quedan 2 menores a propósito (`.gitignore` menciona `try-m/`; `web/README.md` es la plantilla de Vite) y el despliegue en Vercel sigue sin un doc propio en `docs/` (solo está en `AGENTS.md`).

---

## 9. Protocolo para mantener estos mapas al día (sin releer el repo)

**Después de cualquier cambio, actualiza solo lo que toque:**

| Cambiaste… | Actualiza |
|---|---|
| imports o archivos de `web/src/**` | `01` (§2 de la vista y §3 radio de impacto) |
| un JSON, un script de `pipeline/`, el contrato `shared/types.ts` o un módulo de datos del servidor | `02` (§2, §3, §4) |
| un doc, o descubriste que uno miente | `03` (§2 o §4) |
| una decisión de diseño | este archivo §4 (nuevo `D#`) **y** `03` §3 (su fila) |
| el estado del proyecto (hecho/pendiente) | este archivo §8 |

**Comprobaciones rápidas que sustituyen leer código** (desde la raíz):

```bash
# ¿Quién usa este archivo? (radio de impacto antes de editarlo)
grep -rln "hud/kit" web/src                      # sustituye "hud/kit" por la ruta/nombre
grep -rln "@shared/types" web/src server/src
# ¿Qué archivos de la web leen un campo del dataset? (cambia "profiles" por summary, topology, findings…)
grep -rlw "profiles" web/src --include=*.ts --include=*.tsx | grep -v "data/"
# ¿Todos los equipos del catálogo tienen su entrada en la escena 3D? (hoy: «sin PARTS: ninguno»)
python3 -I - <<'EOF'
import json, re
cat = [e['id'] for e in json.load(open('shared/catalog.json'))['equipment']]
src = open('web/src/scene/layout.ts').read()
keys = set(re.findall(r"^\s+'?([a-z0-9-]+)'?: part\(", src, re.M)) | {f'light-{n}' for n in range(1, 5)}
print('sin PARTS:', [c for c in cat if c not in keys] or 'ninguno')
EOF
# ¿Cambió el repo desde estos mapas?
git log --oneline -5 && git status --short
```

**Si algo falla:** `npm run typecheck` (tipos de servidor y web) → `npm test` → recorrer `?demo=1` y `/bi` en el navegador. La web **no tiene tests automáticos**.

---

## 10. Glosario mínimo (para no tropezar con la jerga del dominio)

| Término | Significa |
|---|---|
| **Unifilar** | diagrama eléctrico simplificado (un solo trazo por circuito): de la red a transformadores, tableros y equipos |
| **kW / kWh** | potencia que se pide en un instante / energía consumida en el tiempo |
| **HP / HFP** | hora punta (18–23 h lun–sáb sin feriados, tarifa más cara) / fuera de punta |
| **BRG** | etiqueta del recibo para la energía activa total facturada; es la base del «≈ 82 % de cobertura» (la sigla no se expande en el repo) |
| **Reactiva (kVAr / kVArh)** | energía extra que ciertos motores necesitan; su exceso genera un recargo en el recibo |
| **Demanda máxima / coincidente** | pico de potencia que se cobra cada mes; la coincidente cae a las 18:45–19:00 |
| **IGV** | impuesto (18 %); todas las cifras de ahorro van **sin** IGV |
| **TR-1 / TR-2** | transformadores (630 kVA: iluminación y emergencia; 1 250 kVA: aire acondicionado) |
| **TG-TR1 / TG-TR2** | tableros generales de iluminación / de aire acondicionado (TG-TR2 = suma de sus 8 hijos) |
| **TGE · TTA · TD-FE** | tablero general de emergencia · conmutador de transferencia (lado normal y lado generador) · tablero de fuerza de emergencia |
| **Chiller** | enfriador de agua (el equipo individual que más consume) |
| **UMA · BAHP/BAHS · VM** | unidad manejadora de aire · bombas de agua helada primarias/secundarias (interpretación del rótulo) · ventilación mecánica |
| **Hallazgo / recomendación** | un `Finding`: ahorro en soles con rango, esfuerzo, confianza, evidencias, pasos y fórmula |
| **Sol** | proveedor de voz (texto a voz + transcripción); **Vatio** es el nombre del agente y del producto |
| **Offline (modo sin conexión)** | el agente responde con reglas locales, sin llamar a un modelo |
