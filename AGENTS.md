# AGENTS.md — HACK[CIS] UNI 2026 · Track IA & Energía (Zeia)

Repositorio de trabajo para el reto **«Agente de Eficiencia Energética»** de **Zeia** en la hackathon **HACK[CIS] UNI 2026 · The Agentic Era** (organizan IEEE CIS UNI y DSC UNI).
Fuente principal: https://hackcis.lat/tracks/energia · Información extraída el **2026-11-28**.

## Resumen en 30 segundos
- **Qué construir:** prototipo **web o chatbot** con un **agente de IA** que lea **diagramas unifilares** + **consumo (CSV de 6 meses)** + **recibos de luz**, detecte patrones y **explique recomendaciones de ahorro**.
- **Usuario:** gerencias generales de empresas multisede (comida rápida, bancos, tiendas por departamento) que gastan > S/ 50 000/mes en energía. Pérdidas de hasta USD 50 000/año por no conocer su infraestructura.
- **Criterio del sponsor:** claridad de las recomendaciones **para alguien sin conocimientos técnicos**.
- **Sin medidores reales:** se trabaja solo con la data entregada (confidencial).
- **Plazo de entrega: mié 2 dic 2026, 4:00 p. m. (hora de Lima)** — repo + video demo ≤ 1 min + PDF ≤ 7 láminas, en https://hackcis.lat/equipos/mi-equipo. Commits fuera de plazo no valen.
- **Premio del track:** S/ 500. 5 finalistas por track → Gran Final sáb 5 dic (Auditorio FIIS, UNI), pitch de 4 min + 2 min de preguntas.
- **Rúbrica de entrega (100 pts):** Prototipo funcionando 25 · Problema/reto 20 · Uso de agentes de IA 20 · Viabilidad técnica y de negocio 20 · Presentación 15. Desempate: «Prototipo funcionando», luego «Viabilidad».
- **Licencia:** la solución final debe ser open source **MIT** (autoría del equipo, a disposición del sponsor para pilotear).

## Directorio

```
.
├── AGENTS.md                      ← este archivo (índice + reglas para agentes)
├── .gitignore                     ← ignora data/raw/* (salvo su README), data/processed/, server/.env y server/.gasto.json
├── docs/
│   ├── 01-reto-energia-zeia.md    ← el reto completo: objetivo, problemática, solución esperada, usuarios, restricciones, criterio
│   ├── 02-bases-y-reglas.md       ← bases oficiales: elegibilidad, equipos, rúbricas, premios, propiedad (MIT), changelog, inconsistencias
│   ├── 03-cronograma.md           ← línea de tiempo, bootcamp y agenda de la Gran Final
│   ├── 04-entrega-y-checklist.md  ← qué entregar + mapeo rúbrica → qué mostrar (análisis propio)
│   ├── 05-sobre-zeia.md           ← sponsor: producto, funciones, casos, contacto
│   ├── 06-evento-general.md       ← evento, 3 tracks, sponsors, FAQ, enlaces y contactos
│   ├── 07-producto-y-arquitectura.md ← producto, arquitectura y reparto del prototipo Vatio
│   ├── 08-datos-y-metodologia.md  ← metodología de datos, supuestos y hallazgos
│   ├── 09-entrega-y-pitch.md      ← video, pitch de 4 min, preguntas del jurado, checklist
│   ├── 10-simplificacion-y-flujo-mvp.md ← reglas para reducir la UI (claridad) + flujo MVP de la demo
│   └── entrega/                   ← láminas (HTML + PDF) para la entrega
├── data/
│   ├── README.md                  ← qué contiene la data del reto y cómo se usa (sin datos confidenciales)
│   ├── raw/                       ← unifilar, CSV y recibos originales (se copian a mano; git los ignora, solo se versiona su README.md)
│   ├── processed/                 ← JSON reales derivados por el pipeline (ignorado por git)
│   └── sample/                    ← JSON anonimizados (SÍ se versiona)
├── pipeline/                      ← Python + DuckDB: CSV y recibos → JSON, hallazgos
├── server/                        ← Node + Hono: API, simulador y agente de IA
│   ├── src/bi/                    ← BI: POST /api/bi/chart (IA con reglas de respaldo)
│   ├── src/spend.ts               ← tope de gasto de IA (VATIO_LIMITE_USD) → GET /api/gasto
│   ├── scripts/gasto-bedrock.ts   ← prueba de conexión y gasto con Claude en Bedrock
│   └── .env.example               ← variables de entorno (proveedor, modelo, tope de gasto)
├── web/                           ← React + three.js: edificio 3D, HUD, chat, unifilar
│   └── src/bi/                    ← tablero de BI (ruta /bi)
├── shared/                        ← contrato de datos (types.ts), catálogo de equipos, bi.ts (contrato del BI) y findingCopy.ts
└── sources/                       ← snapshots de texto de las páginas fuente (evidencia, sin editar)
    ├── tracks-energia.txt         ← https://hackcis.lat/tracks/energia
    ├── tracks.txt                 ← https://hackcis.lat/tracks
    ├── bases.txt                  ← https://hackcis.lat/bases
    └── home.txt                   ← https://hackcis.lat/
```

## Dónde buscar cada cosa
| Necesito… | Archivo |
|---|---|
| Entender el reto y el criterio del sponsor | `docs/01-reto-energia-zeia.md` |
| Fechas y horas límite | `docs/03-cronograma.md` |
| Qué entregar y cómo me califican | `docs/04-entrega-y-checklist.md`, `docs/02-bases-y-reglas.md` (sección 05) |
| Reglas, propiedad, conducta | `docs/02-bases-y-reglas.md` |
| Contexto de Zeia (lenguaje del dominio, funciones, casos) | `docs/05-sobre-zeia.md` |
| Enlaces: Discord, WhatsApp, login, entrega | `docs/06-evento-general.md` |
| Estado de la data del reto | `data/README.md` |
| Reglas de la interfaz (qué mostrar y qué plegar) y flujo MVP de la demo | `docs/10-simplificacion-y-flujo-mvp.md` |
| Tablero de BI (`/bi`): contrato, servidor y pantalla | `shared/bi.ts`, `server/src/bi/`, `web/src/bi/` |
| Tope de gasto de IA, proveedor (Bedrock/API directa) y modelos | `server/src/spend.ts`, `server/.env.example` |

## Estado del prototipo (Vatio) — 2026-11-30
- **Construido:** `pipeline/` (CSV + recibos → JSON, hallazgos), `server/` (API, simulador, agente con herramientas y modo sin conexión), `web/` (edificio 3D, HUD, chat, unifilar, modo demo `?demo=1`), `shared/` (contrato de datos). Ver `docs/07-producto-y-arquitectura.md`, `docs/08-datos-y-metodologia.md` y `docs/09-entrega-y-pitch.md`.
- **Datos:** descargados en `data/raw/` (ignorado por git) y procesados a `data/processed/` (ignorado). `data/sample/` es la versión anonimizada que sí se versiona. Resumen del esquema en `data/README.md`.
- **Interfaz simplificada (2026-12-02):** la UI se redujo para que una gerencia sin conocimientos técnicos la entienda; reglas y flujo MVP de la demo en `docs/10-simplificacion-y-flujo-mvp.md`. Controles extra con `?advanced=1`. Un solo texto en lenguaje llano por recomendación en `shared/findingCopy.ts`.
- **Tablero de BI (2026-12-02):** ruta `/bi` (enlace «Tablero» en la barra superior), módulo independiente del edificio 3D y del chat. Tiene KPIs + panorama por defecto, un «Analizador» donde se pide un gráfico en español y se ajusta («ahora en soles», «solo el piso 2») y «Mi tablero» con lo guardado (en `localStorage`, clave `vatio-bi-tablero`). `POST /api/bi/chart` recibe `{ prompt }` o `{ spec }`; la IA **nunca escribe código ni consultas**: solo llena un `BiChartSpec` (`shared/bi.ts`) que el servidor valida con zod. Si no hay modelo, se alcanzó el tope de gasto o la IA falla/elige algo inválido, responde con reglas sin IA (`server/src/bi/rules.ts`; el campo `source` indica `ia` o `reglas`).
- **Proveedor de IA y tope de gasto (2026-12-02):** el servidor usa Claude en **Amazon Bedrock** con `VATIO_PROVIDER=bedrock` + `AWS_BEARER_TOKEN_BEDROCK` + `AWS_REGION`, o la API directa con `ANTHROPIC_API_KEY`; `VATIO_MODEL` elige el modelo y `VATIO_BI_MODEL` (opcional) uno distinto solo para el BI. `VATIO_LIMITE_USD` es el tope de gasto compartido por el chat y el BI: al alcanzarlo todo pasa a modo sin conexión al instante. El acumulado vive en `server/.gasto.json` (se reinicia borrándolo; ruta alternativa con `VATIO_GASTO_FILE`) y se consulta en `GET /api/gasto`. Según `server/.env.example`, Haiku 4.5 está probado en la cuenta de Bedrock; Sonnet 5.5 y Opus 5.5 faltan por confirmar. Las tarifas por modelo están en `server/src/spend.ts`.
- **Comandos:** `npm run dev` (server + web), `npm run dev:sample` (con `data/sample/`), `npm run typecheck`, `npm test`. Para probar la conexión con Bedrock: `cd server && node --import tsx scripts/gasto-bedrock.ts --probar`.
- **Entregables:** láminas en `docs/entrega/laminas.pdf`; el video se graba con `?demo=1`.
- **Pendientes:** hacer los commits dentro del plazo; grabar y subir el video; confirmar los modelos de Bedrock que faltan (Sonnet 5.5, Opus 5.5) y ensayar el chat y el BI con el modelo real (los tests usan clientes simulados); ensayar el pitch.

## Reglas para agentes que trabajen en este repo
- **Idioma:** documentación y comunicación en español (con tildes correctas); identificadores de código en inglés o como convenga al stack.
- **Confidencialidad:** la data del reto es «solo para tu equipo y solo para este reto». **Nunca** commitear archivos de `data/raw/` ni pegarlos en issues, PRs, prompts a servicios externos no autorizados o capturas públicas. El repo final será open source (MIT): no incluir datos reales; usar datos sintéticos o anonimizados de ejemplo. En esta copia local `data/raw/` contiene los originales, pero git la ignora (solo se versiona `data/raw/README.md`): antes de cada commit confirma con `git status` que no aparezca nada de `data/raw/`.
- **Secretos:** `server/.env` (token de Bedrock / API key) y `server/.gasto.json` están ignorados por git: nunca commitearlos ni pegarlos en issues, PRs o capturas. `server/.env.example` solo lleva valores de ejemplo.
- **Zona horaria:** todos los plazos son hora de Lima (UTC−5). El reloj del build corre desde sáb 28 nov 00:00; los commits fuera de plazo (después del mié 2 dic 16:00) no cuentan.
- **Prioridad:** un prototipo que **funcione de punta a punta** (25 pts y primer desempate) por encima de funciones extra. Las recomendaciones deben redactarse para un gerente no técnico.
- **Fuentes:** no editar `sources/`; si la web cambia, agregar un nuevo snapshot con fecha. Si algo contradice a la web, manda la web (y el changelog de `/bases`).
- **Datos del sponsor** (Zeia, cifras, contactos) provienen de sitios públicos; verificar antes de citarlos en la entrega.
