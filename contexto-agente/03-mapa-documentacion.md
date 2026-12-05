# 03 · Mapa de documentación del repo

> **Para qué sirve:** saber **qué documento leer** para entender o justificar una decisión/supuesto del diseño, **cuál manda** cuando dos se contradicen y **cuáles están desactualizados**.
> **Cómo se verificó:** se leyeron los 11 docs de `docs/`, `AGENTS.md`, los 3 `README`, `data/README.md`, `server/.env.example` y los docstrings de `shared/`, `pipeline/` y `server/src/agent/`; luego se contrastaron con el código. La deriva de §4 está comprobada, no supuesta.
> Orquestador (aquí están los IDs `D1…D45` de las decisiones): [`00-orquestador.md`](00-orquestador.md) · Front: [`01-mapa-frontend.md`](01-mapa-frontend.md) · Datos: [`02-mapa-datos.md`](02-mapa-datos.md)

## 1. Jerarquía de autoridad (quién manda si hay contradicción)

| # | Manda… | …sobre | Por qué |
|---|---|---|---|
| 1 | La **web oficial** del hackathon y su changelog (`sources/*.txt`, resumido en `docs/02`) | todo lo que sea reglas, plazos y criterios | Lo dice `AGENTS.md`: «si algo contradice a la web, manda la web» |
| 2 | **El código** y `shared/types.ts` (+ `shared/bi.ts`, `shared/voice.ts`) | contratos de datos y comportamiento real | Es lo que corre; la cabecera de `types.ts` lo declara contrato |
| 3 | `docs/08-datos-y-metodologia.md` | cifras, supuestos y hechos de los datos | Corrige explícitamente a `docs/07` (§2 y §7: «el doc 07 decía…») |
| 4 | `docs/10-simplificacion-y-flujo-mvp.md` | reglas de la interfaz y flujo de la demo | Incluye el mapa inicial y el modo atención (§8) |
| 5 | `docs/11-voz-sol.md` | todo lo de voz (contrato de Sol, límites) | Verificado contra la cuenta real |
| 6 | `docs/07-producto-y-arquitectura.md` | visión, arquitectura y reparto original | Fuente de verdad del **diseño inicial**; partes ya superadas (ver §4) |
| 7 | `docs/09`, `docs/04`, `README.md` | entrega, pitch, checklist | Operativos; dependen de 1 |

Regla práctica: **si un doc cita una cifra, el JSON de `data/sample/` o el código mandan.** Si un doc dice «el archivo X hace Y» y no coincide, el archivo manda y hay que corregir el doc (anótalo en §4).

---

## 2. Inventario de documentos

### 2.1 Reglas del proyecto y contexto del reto (leer primero)

| Archivo | Qué contiene | Léelo cuando… | Frescura |
|---|---|---|---|
| `AGENTS.md` | Resumen de 30 s, directorio, «dónde buscar cada cosa», estado del prototipo, reglas para agentes (idioma, confidencialidad, secretos, zona horaria, prioridad) | siempre, es la puerta de entrada | Actualizado el 2026-12-02 (punteros a `contexto-agente/` y al despliegue; ver §4) |
| `docs/01-reto-energia-zeia.md` | El reto completo: objetivo, problemática (USD 50 000/año), solución esperada, usuarios (>S/ 50 000/mes), **restricción** (datos entregados, sin medidores reales), **criterio del sponsor** | necesitas justificar *por qué* el producto es así | Vigente (nota de la data actualizada el 2026-12-02) |
| `docs/05-sobre-zeia.md` | Quién es el sponsor, sus 6 funciones, casos | redactas pitch/láminas o el vocabulario del dominio | Vigente; datos públicos: **verificar antes de citar** |

### 2.2 Producto, arquitectura y diseño

| Archivo | Qué contiene | Léelo cuando… |
|---|---|---|
| `docs/07-producto-y-arquitectura.md` | **Hechos del caso** (§0), experiencia (§1), arquitectura y **propiedad de carpetas** (§2), diseño visual (§3), **especificación por dueño**: Datos §4.1, Servidor/agente §4.2, Escena §4.3, UI §4.4, criterios de «terminado» §5 | quieres el *porqué original* de una pieza (agente, escena, pipeline). Para UI usa `docs/10` primero |
| `docs/10-simplificacion-y-flujo-mvp.md` | **Reglas de oro de la UI** (§1), **flujo MVP de 60 s** (§2), qué se queda/pliega/quita por componente (§3), propiedad de archivos (§4), interfaz compartida `useHud.advanced`/`Disclosure` (§5), estado (§6), mapa y modo atención (§8) | vas a tocar `web/src/ui/**` o `web/src/sites/**` |
| `docs/11-voz-sol.md` | Modo conversación: uso, **contrato verificado de Sol** (§2), arquitectura (§3), config (§4), qué está verificado y cómo (§5), seguridad y costos (§6), **limitaciones** (§7) | tocas `web/src/voice/**`, `server/src/voice/**`, `shared/voice.ts`, `shared/speech.ts` |

### 2.3 Datos y metodología

| Archivo | Qué contiene | Léelo cuando… |
|---|---|---|
| `docs/08-datos-y-metodologia.md` | Entradas/salidas (§1), **limpieza** (§2), **hora punta descubierta** (§3), recibos, precios y **anomalía de setiembre** (§4), **cobertura 82 %** (§5), horario de tienda (§6), **7 hallazgos con fórmulas** + descartados (§7), calidad y límites (§8), anonimizado (§9), estructura del pipeline (§10) | cambias o cuestionas **cualquier cifra** o regla de datos |
| `data/README.md` | Qué contiene la data del reto (sin datos confidenciales) y cómo se usa | primera vez con `data/` |
| `data/processed/meta.json`, `quality.json` (generados) | Supuestos (FX, HP, anualización, definición de precio marginal) y validaciones | necesitas el valor *exacto* de un supuesto: **`meta.json` es la fuente máquina-legible** |
| `shared/types.ts` (cabecera + comentarios por campo) | Contrato; unidades (PEN, kWh, kW, hora de Lima); convenciones (`Range3`, sin IGV) | siempre que lees o escribes un JSON |
| `shared/sites.ts` | Ubicaciones y cifras de demostración. Origen de los datos de la piloto en `02` §3c | tocas el mapa o las herramientas multisede |
| `shared/catalog.json` (`_nota`) | Cómo se derivó el catálogo y qué significa `rawUnit`, `parentId`, `zone` | tocas equipos |

### 2.4 Entrega, evento y reglas de la competencia

| Archivo | Qué contiene | Léelo cuando… |
|---|---|---|
| `docs/02-bases-y-reglas.md` | Bases oficiales: elegibilidad, equipos, **rúbrica (100 pts)**, premios, **propiedad (MIT)**, **changelog oficial**, **inconsistencias de la web** (§⚠️) | dudas de reglas o de plazo |
| `docs/03-cronograma.md` | Línea de tiempo, bootcamp, agenda de la Gran Final | fechas y horas (todas Lima, UTC−5) |
| `docs/04-entrega-y-checklist.md` | Qué entregar y **mapeo rúbrica → qué mostrar** (análisis propio) | decides qué priorizar |
| `docs/09-entrega-y-pitch.md` | Qué se entrega y dónde (datos reales en `entrega-real/`), historia de la demo como plataforma agéntica, **grabación reproducible** (`scripts/demo/`), texto del narrador, **pitch de 4 min**, **preguntas probables del jurado**, lista de verificación final (`?demo=1` como respaldo) | preparas la entrega o la final |
| `docs/06-evento-general.md` | Evento, 3 tracks, sponsors, FAQ, enlaces | contexto general (poco relevante para código) |
| `docs/entrega/laminas.html` → `laminas.pdf` (+ `img/*.jpg`, `fonts/`) | 8 páginas 16:9 (portada + 7 de contenido). La portada muestra el modo atención y la lámina 4 muestra el mapa. El HTML es la fuente editable | actualizas las láminas |
| `docs/entrega/laminas.template.html` (+ `scripts/demo/build-laminas.mts`) | Plantilla de 9 páginas **sin cifras** (marcadores `{{…}}` que rellena el servidor en ejecución). Con `npm run dev` genera `entrega-real/laminas/laminas.pdf` con datos reales (no versionado); con `dev:sample`, una versión pública | no escribas cifras en la plantilla |
| `README.md` (raíz) | Qué hace Vatio, cómo ejecutarlo, arquitectura, honestidad de los datos, licencia | lo primero que verá el jurado |
| `server/README.md` | Variables del servidor, endpoints, herramientas del agente, simulaciones, voz | tocas el servidor |
| `server/.env.example` | **Todas las variables de entorno** + modelos de Bedrock probados y precios de referencia | configuras IA, voz o topes de gasto |
| `sources/*.txt` | Snapshots (2026-11-28) de las páginas oficiales. **No editar**; si la web cambia, añade un snapshot nuevo con fecha | verificas una regla contra la fuente |

### 2.5 Documentos que parecen documentación pero no lo son

| Archivo | Qué es |
|---|---|
| `web/README.md` | **Plantilla de Vite** sin información del proyecto. Ignorar. |
| `hierarchy.py` (raíz) | Script exploratorio huérfano (lee un `data_electric.csv` inexistente). |
| `LICENSE` | MIT; debe llevar el nombre del equipo. |

---

## 3. Mapa decisión → dónde está justificada → dónde se implementa

Los IDs `D1…D45` están definidos (con su razón) en [`00-orquestador.md`](00-orquestador.md) §4. Aquí está el rastro: **documento que lo respalda → código que lo cumple.**

### 3.1 Producto y experiencia

| ID | Decisión | Contexto / justificación | Implementación |
|---|---|---|---|
| D1 | Producto = mapa de tiendas + agente + edificio 3D vivo + unifilar; usuario = gerencia sin formación técnica | `docs/01` (criterio del sponsor), `docs/07 §1`, `docs/04` | `web/src/scene/**`, `web/src/ui/**`, `server/src/agent/**` |
| D2 | **Claridad antes que cantidad**: ≤ 3 cifras por panel, lenguaje llano, un botón principal, el detalle plegado | `docs/10 §1, §3` | `web/src/ui/hud/**`; plegable único `Disclosure` en `hud/kit.tsx` |
| D3 | Toda recomendación se lee en 10 s: *qué pasa → cuánto ahorra → qué hacer → qué tan seguros estamos* | `docs/07 §1`, `docs/10 §1.3 y §3` | `web/src/ui/hud/Findings.tsx`; prompt en `server/src/agent/prompt.ts` |
| D4 | Un solo texto llano por recomendación, aplicado en web **y** servidor | `docs/10 §6`, docstring de `shared/findingCopy.ts` | `shared/findingCopy.ts` → `web/src/data/useDataset.ts`, `server/src/dataset.ts` |
| D5 | Los controles extra viven tras `?advanced=1` | `docs/10 §2 y §5` | `web/src/ui/hud/layout.ts` (`useHud.advanced`) |
| D6 | Recorrido automático de 54 s (`?demo=1`) como respaldo del guion del video | `docs/09 §2–3`, `docs/10 §2` | `web/src/ui/demo.tsx` |
| D7 | Voz (Sol) es opcional: sin clave/saldo/micrófono todo sigue escrito | `docs/11 §1, §6, §7` | `web/src/voice/**`, `server/src/voice/**` |
| D8 | BI como módulo separado `/bi`; la IA **nunca** escribe código ni consultas, solo llena un `BiChartSpec` validado; sin IA, reglas | `AGENTS.md` (Tablero de BI), docstrings de `shared/bi.ts` y `server/src/bi/planner.ts` | `web/src/bi/**`, `server/src/bi/**` |
| D9 | Estética: cabina nocturna, vidrio esmerilado, un solo color de marca *volt* (`#c8f33c`) para ahorro/acción; rojo/ámbar solo problemas | `docs/07 §3`, `docs/10 §1.6` | `web/src/index.css` (`@theme`), `web/src/theme.ts` |
| D39 | Mapa inicial con una piloto y diez tiendas con cifras de demostración | `docs/10 §8`, `docs/09 §2 y §5` | `web/src/sites/**`, `shared/sites.ts`, `web/src/{store,nav}.ts` |
| D40 | Modo atención con hasta tres focos, detalle progresivo y retorno por Esc | `docs/10 §8` | `web/src/scene/{attention.ts,AttentionLayer.tsx}`, `web/src/ui/hud/{AttentionHeader,Findings}.tsx` |

### 3.2 Arquitectura

| ID | Decisión | Contexto | Implementación |
|---|---|---|---|
| D10 | Monorepo con contrato compartido (`shared/`); cambios **aditivos** | cabecera de `shared/types.ts`, `docs/07 §2` («regla de oro») | `shared/*`, workspaces de `package.json` |
| D11 | Datos precalculados en JSON; el servidor los sirve y la web puede leerlos de disco sin servidor | `docs/07 §2` (Datos), `docs/08 §1` | `server/src/dataset.ts`, plugin `dataFallback` en `web/vite.config.ts` |
| D12 | Prioridad `VATIO_DATA_DIR` → `processed` → `sample`; `summary.json` se escribe **último** y atómico; recarga por `mtime` | docstring de `pipeline/build.py` e `io_utils.py`, `docs/08 §1` | `pipeline/io_utils.py`, `server/src/dataset.ts` |
| D13 | `shared/catalog.json` es la **única** fuente de ids y árbol; `zone` es referencial | `_nota` del catálogo, `docs/07 §0` | todo el repo lo lee |
| D14 | El 3D se anima con el **día típico** (`profiles.json`), no con la serie completa | `docs/07 §4.3` («Datos → visual») | `web/src/scene/live.ts` |
| D15 | El unifilar se deriva de `parentId` + una arista extra del generador | `docs/07 §0` (árbol validado por correlación), `docs/08 §2` | `pipeline/export_series.py::topology_json`, `web/src/ui/unifilar/layout.ts` |

### 3.3 Agente e IA

| ID | Decisión | Contexto | Implementación |
|---|---|---|---|
| D16 | Agente con herramientas validadas con zod (28 en chat, 29 en voz), bucle de hasta 14 rondas, caché de prompt | `docs/07 §4.2`, `server/README.md` | `server/src/agent/{tools,live,prompt}.ts` |
| D17 | Modo **sin conexión determinista** con herramientas locales. Los mosaicos requieren internet | `docs/07 §4.2` (Modo offline), `docs/09 §4` (Plan B) | `server/src/agent/offline.ts`, `web/src/ui/chat/mockChat.ts` (solo UI) |
| D18 | Claude en **Bedrock** (Haiku 4.5 probado) o API directa; **tope de gasto** compartido chat+BI; al alcanzarlo, todo pasa a offline | `server/.env.example`, `AGENTS.md` (Proveedor), docstring de `server/src/spend.ts` | `server/src/app.ts`, `server/src/spend.ts`, `GET /api/gasto` |
| D19 | Si la IA falla antes de emitir texto, 30 s de modo offline; si ya habló, se emite un `error` | `server/README.md` (Datos y chat) | `server/src/app.ts` (`degradedUntil`, `LIVE_RETRY_MS`) |
| D20 | El agente **solo habla con cifras que devuelven las herramientas**; no inventa montos, rangos ni equipos | `docs/07 §4.2` (System prompt), `docs/09 §5` | `server/src/agent/prompt.ts` |
| D21 | Simulador what-if sobre datos reales; devuelve siempre sus supuestos | `docs/07 §4.2`, `server/README.md` (Simulaciones) | `server/src/simulate.ts`, `web/src/ui/hud/Simulator.tsx` |
| D22 | En voz: frase corta primero, máximo 35 palabras y acciones sincronizadas con la frase anterior | `docs/11 §3`, `voicePrompt` | `server/src/agent/prompt.ts`, `web/src/voice/conductor.ts` |
| D41 | Navegación multisede y lenguaje de gerencia (soles y acción con responsable) | `docs/10 §8`, `docs/09 §2–4` | `server/src/agent/{prompt,tools,offline}.ts`, `shared/findingCopy.ts`, `web/src/ui/uiActions.ts` |

### 3.4 Datos y metodología

| ID | Decisión / supuesto | Contexto | Implementación |
|---|---|---|---|
| D23 | **Cifras sin IGV** (se recupera como crédito fiscal) | `docs/08 §4`, `meta.json → currencyNote` | `pipeline/prices.py`, `summary.py` |
| D24 | Ahorros como **rango** low/base/high; «lo conservador gana»; fórmula reproducible en `calc` | docstring de `pipeline/findings.py`, `docs/08 §7` | `pipeline/findings.py` |
| D25 | Anualizar: energía = patrón reciente (jul–set) × 365; recibo = mensual × 12; **sin verano** | `docs/08 §7 y §8`, `meta.json → annualization` | `pipeline/findings.py`, `pipeline/prices.py` (`ANNUAL`) |
| D26 | FX = S/ 3,50 por US$ (el recibo no lo trae) | `docs/08 §4`, `meta.json → fx` | `pipeline/bills.py` (`FX_PEN_PER_USD`) |
| D27 | Hora punta = 18–23 h, lun–sáb, **sin feriados** (la que mejor reproduce el recibo, error 0,45 %) | `docs/08 §3` | `pipeline/tariff.py` |
| D28 | **Cobertura ≈ 82 %** se muestra, no se esconde (y se vuelve hallazgo) | `docs/07 §0`, `docs/08 §5`, `docs/10 §2` | hallazgo `coverage-gap`, `Overview.tsx` («Sobre estos datos») |
| D29 | Se confía en `tg-tr1` sobre los sub-medidores de luces (+8 %): kWh de luces × 0,923 | `docs/08 §2` | `pipeline/analysis.py::light_scale` |
| D30 | Los huecos **no se inventan**: hora con < 30 min → `null`; solo los **totales** se completan con el promedio mes/tipo de día/hora | `docs/08 §2` (punto 5) | `pipeline/core.py` (`MIN_MINUTES_PER_HOUR`, `fill_gaps_typical`) |
| D31 | Horario de la tienda **inferido** (10–22 h) de la curva de luces | `docs/08 §6` | `pipeline/analysis.py::store_hours`, `summary.energy.storeOpenHours` |
| D32 | Precio marginal por kWh = generación + peajes AD15/AD6 + LER + FISE (sin FOSE) | `docs/08 §4` | `pipeline/prices.py` |
| D33 | El hallazgo de **precio de la energía no se suma** al ahorro total (depende de negociar) | `docs/08 §7`, `Summary.savings.excludesNegotiation` | `pipeline/summary.py::build_summary` |
| D34 | Se **descartaron** desbalance de tensión, THD, fin de semana, ventilación 24 h y generador por no ser accionables | `docs/08 §7` («Descartado») | (ausencia de hallazgo) |
| D35 | **Anonimizado**: factor global fijo (no se publica) + ruido pequeño determinista; solo `data/sample/` se versiona | `docs/08 §9`, `docs/07 §4.1` (8) | `pipeline/build.py`, `pipeline/tests/test_sample.py` |

### 3.5 Proceso y entrega

| ID | Decisión | Contexto | Implementación / lugar |
|---|---|---|---|
| D36 | **Confidencialidad** de `data/raw/` (y de `processed/`); secretos solo en `server/.env` | `AGENTS.md` (Reglas), `docs/02 §06`, `data/README.md` | `.gitignore`, `pipeline/tests/test_sample.py` |
| D37 | Licencia MIT; plazo mié 2 dic 2026 16:00 (Lima); entrega = repo + video ≤ 1 min + PDF ≤ 7 láminas de contenido (portada y cierre no cuentan); prioridad: prototipo de punta a punta | `docs/02 §05–§06`, `docs/03`, `docs/04`, `docs/09 §1 y §6` | `LICENSE`, `docs/entrega/` |
| D38 | En producción viaja `data/processed/` (datos reales, solo para los jurados; `data/sample/` de respaldo) y la API corre como función de Vercel reutilizando la app Hono *(sin commitear)* | `AGENTS.md` («Estado del prototipo → Despliegue en Vercel»), comentarios de `.vercelignore` y docstring de `api/index.ts`. **Sin doc propio** en `docs/` | `vercel.json`, `api/index.ts`, `.vercelignore` |
| D42 | La demo y las láminas para el jurado usan los datos reales de la piloto; la salida va a `entrega-real/` (ignorado por git), el repo y las capturas públicas usan la muestra | `docs/09 §1–3`, `AGENTS.md` (Confidencialidad) | `scripts/demo/*`, `docs/entrega/laminas.template.html`, `.gitignore` |
| D43 | El producto se presenta como plataforma agéntica (el video se pasa del minuto a propósito) | `docs/09 §2` | `scripts/demo/record.mts` (guion), `docs/09` |
| D44 | Una sola barra y un solo contexto entre mapa, edificio, diagrama y tablero; chat y voz abren el 3D desde `/bi` | `docs/10 §11` | `web/src/nav.ts`, `web/src/ui/hud/TopBar.tsx` (`LensSelector`), `web/src/bi/BiApp.tsx` |
| D45 | Rótulos honestos del origen de las cifras («Datos reales» / «Datos de muestra» / «Cifras de demostración») y ahorro total siempre el de `get_summary` | `docs/10 §11–12` | `web/src/sites/model.ts` (`sourceLabel`), `server/src/agent/{tools,prompt}.ts`, `server/scripts/verify-chat.ts` |

---

## 4. Deriva documentación ↔ código (comprobada)

> **Estado al 2026-12-02:** se encontraron 16 desajustes; **14 se corrigieron ese mismo día** en los propios docs (✅) y quedan 2 menores que se dejaron a propósito (⏳). Si encuentras otro, agrégalo con su fecha. Los docs corregidos conservan el contexto histórico y añaden una nota que remite al doc que manda.

| # | Decía… | Pero el repo… | Estado |
|---|---|---|---|
| 1 | `AGENTS.md`: «solo se versiona `data/raw/README.md`» | ese archivo **no existe** (se borró en el commit `87bfb05`) | ✅ `AGENTS.md` ya dice que git ignora todo `data/raw/`. (`.gitignore` conserva `!data/raw/README.md`: inofensivo) |
| 2 | `AGENTS.md`: «Estado del prototipo — 2026-11-30» | el contenido es del 2026-12-02 | ✅ fecha corregida |
| 3 | `docs/01`: los archivos «aún NO están descargados» | `data/raw/` ya los tiene (ignorados por git) | ✅ `docs/01` |
| 4 | Modelo por defecto `claude-sonnet-5-5` con `ANTHROPIC_API_KEY` (`docs/07 §4.2`, `server/README.md`, `README.md`, `docs/09 §2`) | el equipo usa **Bedrock + Haiku 4.5** (`server/.env.example`); Sonnet 5.5 es el defecto solo de la API directa | ✅ los 4 documentos describen ambos proveedores |
| 5 | `docs/07 §2`: «sintético de `make_stub.py`»; `docs/08 §10` lo listaba | `make_stub.py` **no existe**; la muestra sale de `build.py --anonymize` | ✅ `docs/07` y `docs/08` |
| 6 | `docs/08`: «20 pruebas» | hay **26** (`pytest --collect-only`) | ✅ cabecera y §10 de `docs/08` |
| 7 | `docs/07 §0` y §4.1: arranque de chillers, sub-medidores «~5 %», anomalía del piso 2 | `docs/08 §2 y §7` lo corrigió al medirlo | ✅ `docs/07` conserva la frase y remite a `docs/08` con la cifra corregida |
| 8 | `docs/07 §4.4`: UI v1 (selector Potencia/Costo, velocidades, simulador visibles) | `docs/10` la reemplaza | ✅ nota «Superada en parte por `docs/10`» en `docs/07 §4.4` |
| 9 | `docs/08 §7`: ahorro base ≈ S/ 47 900 | son cifras de **datos reales**; `data/sample/` da otras (S/ 43 900) y `docs/09`/láminas usan la muestra | ✅ nota aclaratoria en `docs/08 §7` |
| 10 | `AGENTS.md` (Pendientes): «ensayar el chat y el BI con el modelo real» | el agente **en modo voz** sí se probó con Haiku 4.5 real (`docs/11 §5`) | ✅ `AGENTS.md` lo distingue |
| 11 | `docs/10 §4`: propiedad de archivos «Codex / Agy / Coordinador» | reparto de una sesión paralela; hoy no hay dueños | ✅ nota histórica en `docs/10 §4` |
| 12 | `.gitignore`: `try-m/…`, `pnpm-*` | la carpeta `try-m/` no existe en esta copia | ⏳ se deja: puede existir en la máquina de otro integrante (`.vercelignore` también la lista) |
| 13 | `web/README.md` | plantilla genérica de Vite, sin información del proyecto | ⏳ se deja: no es incorrecta, solo irrelevante |
| 14 | `docs/07 §4.2`: lista corta de herramientas del agente | hoy son 28 en chat y 29 en voz | inventario vigente en `02` §4 y `server/src/agent/tools.ts` |
| 15 | Ningún doc describía el despliegue (`vercel.json`, `api/index.ts`, `.vercelignore`) | existen (sin commitear) | ✅ parcial: ahora en `AGENTS.md` (directorio, «Dónde buscar», «Estado»); aún **sin doc propio** en `docs/` |
| 16 | `AGENTS.md` y `server/README.md`: el tope de gasto persiste en `server/.gasto.json` | en serverless esa persistencia no es fiable | ✅ ambos lo advierten (y `docs/11 §7` ya decía «por instancia») |

---

## 5. Rutas de lectura mínimas (qué leer para cada tarea)

| Tarea | Lee, en este orden | Ahorras no leyendo… |
|---|---|---|
| Cambiar la UI de un panel | `01-mapa-frontend.md` §2.3 → `docs/10 §1 y §3` → el `.tsx` | `docs/07` completo |
| Cambiar una cifra o regla de datos | `02-mapa-datos.md` §2 y §5 → `docs/08 §3–§7` → `pipeline/<script>.py` | la UI y el servidor |
| Cambiar texto de una recomendación | `shared/findingCopy.ts` → `docs/10 §6` | el pipeline |
| Cambiar el comportamiento del agente | `server/README.md` → `server/src/agent/prompt.ts` y `tools.ts` → `docs/07 §4.2` | la escena 3D |
| Tocar la voz | `docs/11` → `shared/voice.ts` → `web/src/voice/engine.ts` | todo lo demás |
| Preparar entrega / pitch | `docs/09` → `docs/04` → `docs/02` (rúbrica y plazo) | código |
| Verificar una regla de la competencia | `docs/02` → `sources/bases.txt` (la web manda) | — |
| Entender el caso de negocio | `docs/01` → `docs/05` → `README.md` | — |

## 6. Cómo mantener este mapa

- Cada vez que **crees o borres** un doc: actualiza §2.
- Cada vez que **tomes una decisión** nueva: agrégala al orquestador (§4) con un `D#` y su fila en §3.
- Cada vez que **detectes que un doc ya no coincide con el código**: agrega una fila a §4 (y, si puedes, corrige el doc).
- Para comprobar que un archivo citado por un doc existe: `git ls-files | grep <nombre>` (así se detectó `make_stub.py` y `data/raw/README.md`, ambos inexistentes).
