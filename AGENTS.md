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
├── .gitignore                     ← ignora data/raw/ (data confidencial)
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
│   └── entrega/                   ← láminas (HTML + PDF) para la entrega
├── data/
│   ├── README.md                  ← qué contiene la data del reto y cómo se usa (sin datos confidenciales)
│   ├── raw/                       ← unifilar, CSV y recibos originales (ignorado por git)
│   ├── processed/                 ← JSON reales derivados por el pipeline (ignorado por git)
│   └── sample/                    ← JSON anonimizados (SÍ se versiona)
├── pipeline/                      ← Python + DuckDB: CSV y recibos → JSON, hallazgos
├── server/                        ← Node + Hono: API, simulador y agente de IA
├── web/                           ← React + three.js: edificio 3D, HUD, chat, unifilar
├── shared/                        ← contrato de datos (types.ts) y catálogo de equipos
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

## Estado del prototipo (Vatio) — 2026-11-30
- **Construido:** `pipeline/` (CSV + recibos → JSON, hallazgos), `server/` (API, simulador, agente con herramientas y modo sin conexión), `web/` (edificio 3D, HUD, chat, unifilar, modo demo `?demo=1`), `shared/` (contrato de datos). Ver `docs/07-producto-y-arquitectura.md`, `docs/08-datos-y-metodologia.md` y `docs/09-entrega-y-pitch.md`.
- **Datos:** descargados en `data/raw/` (ignorado por git) y procesados a `data/processed/` (ignorado). `data/sample/` es la versión anonimizada que sí se versiona. Resumen del esquema en `data/README.md`.
- **Entregables:** láminas en `docs/entrega/laminas.pdf`; el video se graba con `?demo=1`.
- **Pendientes:** hacer los commits dentro del plazo; grabar y subir el video; probar el agente en vivo con `ANTHROPIC_API_KEY` (solo se validó con un cliente simulado y en modo sin conexión); ensayar el pitch.

## Reglas para agentes que trabajen en este repo
- **Idioma:** documentación y comunicación en español (con tildes correctas); identificadores de código en inglés o como convenga al stack.
- **Confidencialidad:** la data del reto es «solo para tu equipo y solo para este reto». **Nunca** commitear archivos de `data/raw/` ni pegarlos en issues, PRs, prompts a servicios externos no autorizados o capturas públicas. El repo final será open source (MIT): no incluir datos reales; usar datos sintéticos o anonimizados de ejemplo.
- **Zona horaria:** todos los plazos son hora de Lima (UTC−5). El reloj del build corre desde sáb 28 nov 00:00; los commits fuera de plazo (después del mié 2 dic 16:00) no cuentan.
- **Prioridad:** un prototipo que **funcione de punta a punta** (25 pts y primer desempate) por encima de funciones extra. Las recomendaciones deben redactarse para un gerente no técnico.
- **Fuentes:** no editar `sources/`; si la web cambia, agregar un nuevo snapshot con fecha. Si algo contradice a la web, manda la web (y el changelog de `/bases`).
- **Datos del sponsor** (Zeia, cifras, contactos) provienen de sitios públicos; verificar antes de citarlos en la entrega.
