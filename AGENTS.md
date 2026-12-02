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
├── contexto-agente/               ← **mapas para agentes: empieza por `00-orquestador.md`** (front end, datos, documentación y decisiones)
├── .gitignore                     ← ignora data/raw/*, data/processed/, server/.env, server/.gasto.json, server/.voz.json y .vercel
├── vercel.json · api/index.ts · .vercelignore ← despliegue en Vercel (la API reutiliza la app Hono de server/; solo viaja data/sample/)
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
│   ├── 11-voz-sol.md              ← modo conversación por voz (Sol): contrato verificado, arquitectura, configuración, límites
│   └── entrega/                   ← láminas (HTML + PDF) para la entrega
├── data/
│   ├── README.md                  ← qué contiene la data del reto y cómo se usa (sin datos confidenciales)
│   ├── raw/                       ← unifilar, CSV y recibos originales (se copian a mano; git ignora todo su contenido)
│   ├── processed/                 ← JSON reales derivados por el pipeline (ignorado por git)
│   └── sample/                    ← JSON anonimizados (SÍ se versiona)
├── pipeline/                      ← Python + DuckDB: CSV y recibos → JSON, hallazgos
├── server/                        ← Node + Hono: API, simulador y agente de IA
│   ├── src/bi/                    ← BI: POST /api/bi/chart (IA con reglas de respaldo)
│   ├── src/spend.ts               ← tope de gasto de IA (VATIO_LIMITE_USD) → GET /api/gasto
│   ├── src/voice/                 ← voz con Sol: servicio, rutas /api/voice/*, límites y tope de voz
│   ├── scripts/gasto-bedrock.ts   ← prueba de conexión y gasto con Claude en Bedrock
│   ├── scripts/sol-prueba.ts      ← prueba REAL de Sol (texto a voz → voz a texto)
│   └── .env.example               ← variables de entorno (proveedor, modelo, tope de gasto)
├── web/                           ← React + three.js: edificio 3D, HUD, chat, unifilar
│   ├── src/bi/                    ← tablero de BI (ruta /bi)
│   └── src/voice/                 ← modo conversación: motor, micrófono, reproductor, mascota y escenario
├── shared/                        ← contrato de datos (types.ts), catálogo de equipos, bi.ts (contrato del BI), months.ts (el mes como eje común: recibo por mes y día típico por mes), voice.ts (contrato de la voz), speech.ts (texto → frases habladas) y findingCopy.ts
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
| Modo conversación por voz (Sol), mascota, herramientas de voz del agente | `docs/11-voz-sol.md`, `server/src/voice/`, `web/src/voice/`, `shared/voice.ts` |
| Orientarme rápido: qué archivos forman cada vista, de dónde sale cada dato, qué doc justifica cada decisión | `contexto-agente/00-orquestador.md` (y desde ahí `01-mapa-frontend.md`, `02-mapa-datos.md`, `03-mapa-documentacion.md`) |
| Despliegue en Vercel | `vercel.json`, `api/index.ts`, `.vercelignore` (ver «Estado del prototipo») |

## Estado del prototipo (Vatio) — 2026-12-02
- **Construido:** `pipeline/` (CSV + recibos → JSON, hallazgos), `server/` (API, simulador, agente con herramientas y modo sin conexión), `web/` (edificio 3D, HUD, chat, unifilar, modo demo `?demo=1`), `shared/` (contrato de datos). Ver `docs/07-producto-y-arquitectura.md`, `docs/08-datos-y-metodologia.md` y `docs/09-entrega-y-pitch.md`.
- **Datos:** descargados en `data/raw/` (ignorado por git) y procesados a `data/processed/` (ignorado). `data/sample/` es la versión anonimizada que sí se versiona. Resumen del esquema en `data/README.md`.
- **Interfaz simplificada (2026-12-02):** la UI se redujo para que una gerencia sin conocimientos técnicos la entienda; reglas y flujo MVP de la demo en `docs/10-simplificacion-y-flujo-mvp.md`. Controles extra con `?advanced=1`. Un solo texto en lenguaje llano por recomendación en `shared/findingCopy.ts`.
- **Tablero de BI (2026-12-02):** ruta `/bi` (tercera lente de la barra superior: `Edificio 3D · Diagrama · Tablero`), módulo independiente del código del edificio 3D pero **enlazado a él por contexto**: comparte mes, equipo y tipo de día por URL (`web/src/nav.ts`) y trae enlaces «Ver en el edificio →» y, en sentido contrario, «Ver su consumo mes a mes en el tablero →». Tiene KPIs + panorama por defecto, un «Analizador» donde se pide un gráfico en español y se ajusta («ahora en soles», «solo el piso 2») y «Mi tablero» con lo guardado (en `localStorage`, clave `vatio-bi-tablero`). `POST /api/bi/chart` recibe `{ prompt }` o `{ spec }`; la IA **nunca escribe código ni consultas**: solo llena un `BiChartSpec` (`shared/bi.ts`) que el servidor valida con zod. Si no hay modelo, se alcanzó el tope de gasto o la IA falla/elige algo inválido, responde con reglas sin IA (`server/src/bi/rules.ts`; el campo `source` indica `ia` o `reglas`).
- **El mes como eje común (2026-12-02, sin commitear):** selector `Todo · abr … set` en el reloj (con mini barra del recibo de cada mes). Elegir un mes cambia a la vez el edificio 3D, el unifilar, el Resumen (recibo del mes, precio de la energía en US$/MWh y pico, comparados con abril), el panel de equipo, el tablero `/bi`, el chat y la voz: así se ve que **el consumo casi no cambió pero el recibo se duplicó porque el precio de la energía se triplicó**. Un solo punto de entrada: `selectMonth()` (`web/src/data/useDataset.ts`); funciones puras en `shared/months.ts`; el mes viaja en la URL (`?month=2026-07`). El agente gana `set_month`, `get_month_facts` y `get_profile` con `month` (21 herramientas). «Todo» deja la interfaz idéntica a la anterior. Detalle y reglas: `docs/10` §7; mapas: `contexto-agente/01` §2.5b y `02` §3b.
- **Modo conversación por voz (2026-12-02):** botón «Hablar» (barra superior) o tecla `V`. La persona habla, **Sol** transcribe en vivo, el agente (Claude) razona con las herramientas y Vatio **responde hablando** mientras la cámara 3D vuela al equipo, resalta lo importante y muestra una tarjeta de 1–3 cifras; una mascota (chispa lima) escucha, piensa y habla con la boca sincronizada. El agente ganó las herramientas `go_to_zone`, `show_overview`, `set_view`, `play_clock` y (solo en voz) `show_figures`. Sin clave de Sol, sin saldo o sin micrófono todo sigue por escrito con subtítulos. Config: `SOL_API_KEY` (solo en `server/.env`; marcador vacío en `.env.example`), `VATIO_VOZ=0` la apaga, topes `VATIO_VOZ_LIMITE_CARACTERES`/`VATIO_VOZ_LIMITE_SESIONES` (acumulado en `server/.voz.json`, visible en `GET /api/gasto` → `voz`). Detalle, contrato de Sol verificado y limitaciones en `docs/11-voz-sol.md`.
- **Proveedor de IA y tope de gasto (2026-12-02):** el servidor usa Claude en **Amazon Bedrock** con `VATIO_PROVIDER=bedrock` + `AWS_BEARER_TOKEN_BEDROCK` + `AWS_REGION`, o la API directa con `ANTHROPIC_API_KEY`; `VATIO_MODEL` elige el modelo y `VATIO_BI_MODEL` (opcional) uno distinto solo para el BI. `VATIO_LIMITE_USD` es el tope de gasto compartido por el chat y el BI: al alcanzarlo todo pasa a modo sin conexión al instante. El acumulado vive en `server/.gasto.json` (se reinicia borrándolo; ruta alternativa con `VATIO_GASTO_FILE`) y se consulta en `GET /api/gasto`. Según `server/.env.example`, Haiku 4.5 está probado en la cuenta de Bedrock; Sonnet 5.5 y Opus 5.5 faltan por confirmar. Las tarifas por modelo están en `server/src/spend.ts`. **Ojo en despliegues serverless (Vercel):** el acumulado no persiste (el disco es de solo lectura y los errores de escritura se ignoran), así que el tope vive solo en la memoria de cada instancia y no es un límite global fiable; lo mismo vale para los topes de voz.
- **Despliegue en Vercel (2026-12-02, sin commitear ni verificado de punta a punta):** `vercel.json` compila la web (`npm run build -w web` → `web/dist`), reescribe `/api/*` hacia `api/index.ts` (una función con `maxDuration: 60` que exporta `createApp()`, la misma app de `server/src/app.ts`) y empaqueta solo `data/sample/**`. `.vercelignore` excluye `data/raw`, `data/processed`, `.env*`, `server/.gasto.json`, `server/.voz.json`, `pipeline`, `docs` y `sources`, porque la CLI de Vercel **no respeta `.gitignore`**. En producción solo viaja la muestra anonimizada. Las claves (`AWS_BEARER_TOKEN_BEDROCK`, `SOL_API_KEY`…) se configuran en Vercel, no en el repo. Para esto también cambiaron, sin commitear, `package.json` (se añadió `"type": "module"`) y `.gitignore` (línea `.vercel`).
- **Comandos:** `npm run dev` (server + web), `npm run dev:sample` (con `data/sample/`), `npm run typecheck`, `npm test`. Para probar la conexión con Bedrock: `cd server && node --import tsx scripts/gasto-bedrock.ts --probar`. Para probar Sol de verdad (gasta centavos): `cd server && node --import tsx scripts/sol-prueba.ts`.
- **Entregables:** láminas en `docs/entrega/laminas.pdf`; el video se graba con `?demo=1`.
- **Pendientes:** hacer los commits dentro del plazo; grabar y subir el video; confirmar los modelos de Bedrock que faltan (Sonnet 5.5, Opus 5.5) y ensayar el chat escrito y el BI con el modelo real (los tests usan clientes simulados; el agente en modo voz sí se probó con Haiku 4.5 real, ver `docs/11-voz-sol.md` §5); verificar el despliegue en Vercel y commitear sus archivos y `contexto-agente/`; ensayar el pitch; probar el modo voz con micrófono real y en otros navegadores (solo verificado en Chrome con un micrófono simulado).

## Reglas para agentes que trabajen en este repo
- **Idioma:** documentación y comunicación en español (con tildes correctas); identificadores de código en inglés o como convenga al stack.
- **Confidencialidad:** la data del reto es «solo para tu equipo y solo para este reto». **Nunca** commitear archivos de `data/raw/` ni pegarlos en issues, PRs, prompts a servicios externos no autorizados o capturas públicas. El repo final será open source (MIT): no incluir datos reales; usar datos sintéticos o anonimizados de ejemplo. En esta copia local `data/raw/` contiene los originales, pero git la ignora por completo (el `README.md` que antes se versionaba ahí se borró): antes de cada commit confirma con `git status` que no aparezca nada de `data/raw/`.
- **Secretos:** `server/.env` (token de Bedrock / API key / `SOL_API_KEY`), `server/.gasto.json` y `server/.voz.json` están ignorados por git: nunca commitearlos ni pegarlos en issues, PRs o capturas. `server/.env.example` solo lleva valores de ejemplo.
- **Zona horaria:** todos los plazos son hora de Lima (UTC−5). El reloj del build corre desde sáb 28 nov 00:00; los commits fuera de plazo (después del mié 2 dic 16:00) no cuentan.
- **Prioridad:** un prototipo que **funcione de punta a punta** (25 pts y primer desempate) por encima de funciones extra. Las recomendaciones deben redactarse para un gerente no técnico.
- **Fuentes:** no editar `sources/`; si la web cambia, agregar un nuevo snapshot con fecha. Si algo contradice a la web, manda la web (y el changelog de `/bases`).
- **Datos del sponsor** (Zeia, cifras, contactos) provienen de sitios públicos; verificar antes de citarlos en la entrega.
