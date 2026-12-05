# 01 · Mapa del front end (`web/`)

> **Para qué sirve:** saber qué archivos tocar para cambiar **una vista** sin alterar las demás.
> **Cómo se verificó:** el grafo de imports de `web/src/**` se calculó leyendo el código (no es de memoria). Si cambias imports, revisa las tablas de «radio de impacto» (§3).
> Orquestador: [`00-orquestador.md`](00-orquestador.md) · Datos: [`02-mapa-datos.md`](02-mapa-datos.md)

## 0. Cómo levantar el front end

```bash
npm install                      # raíz: es un workspace npm (web + server)
npm run dev                      # server (:8787) + web (:5173) a la vez
npm run dev:sample               # igual, pero fuerza data/sample/ (anonimizada)
npm run dev -w web               # SOLO la web (sirve /api/data/* directo desde disco; chat/simulador no responden)
npm run build -w web             # tsc -b && vite build  → es el «typecheck» de la web; la salida `web/dist` es lo que sirve Vercel (ver orquestador §7)
npm run lint -w web              # oxlint
```

- **La web funciona sin servidor** para ver datos: el plugin `dataFallback` de `web/vite.config.ts` responde `GET /api/data/<nombre>` leyendo `data/processed/` (si existe `summary.json`) y si no `data/sample/`. `VATIO_DATASET=sample` fuerza la muestra.
- **Qué NO funciona sin servidor:** `POST /api/chat` (el chat cae al error amable), `POST /api/simulate` (el simulador de hallazgos), `/api/bi/*` (el tablero BI) y `/api/voice/*`. `/api/health` cae a `{llm:'offline'}`.
- Stack: React 19 · Vite 8 · TypeScript 7 · Tailwind 4 (tokens en `src/index.css` `@theme`) · zustand · framer-motion · three + @react-three/fiber/drei/postprocessing · lucide-react. Alias `@shared` → `../shared`.
- Sin router: `main.tsx` decide por `location.pathname`: **`/bi*` → `bi/BiApp`** (lazy); cualquier otra ruta → `App.tsx` (edificio 3D + HUD).

### URLs de depuración (útiles para ver una vista aislada o capturarla)

| Parámetro | Lo lee | Efecto |
|---|---|---|
| `?month=2026-07` | `ui/Hud.tsx` → `data/useDataset.ts::selectMonth` | mes que ve toda la interfaz (`null`/ausente = todo el periodo); se mantiene en la URL al cambiar |
| `?site=jockey-plaza` | `store.ts`, `nav.ts` | abre una tienda directamente y viaja en los enlaces con el BI |
| `?demo=1` (`&captions=0`) | `ui/demo.tsx` | recorrido automático de 54 s (mapa, piloto en modo atención, detalle, meses y chat) |
| `?advanced=1` | `ui/hud/layout.ts` → `useHud.advanced` | muestra controles extra (métrica, velocidad, Lun–Vie/Sáb–Dom, simulador) |
| `?view=unifilar` / `building` | `Hud.tsx`, `scene/params.ts` | vista inicial |
| `?hour=19` `?day=weekend` `?metric=cost` `?speed=2` `?playing=1` | `Hud.tsx`, `scene/params.ts` | reloj y métrica |
| `?select=chiller-1` `?finding=<id>` `?tab=hallazgos` `?chat=1` `?left=0` | `Hud.tsx` | estado del HUD |
| `?site=centro-civico&attention=0` | `Hud.tsx` | abre la piloto en modo exploración |
| `?hudstate=loading\|error` | `Hud.tsx` → `hud/States.tsx` | fuerza esos estados |
| `?intro=0` `?cam=roof\|yard\|floor-2\|building\|<id>` `?az= &el= &dist=` `?hl=a,b` `?hover=<id>` `?q=0\|1\|2` `?stats=1` `?merge=0` `?hud=0` | `scene/params.ts` | solo escena 3D. `?q=0` fuerza la calidad máxima y `?q=1\|2` la mínima (sin AO, 1×); sin `?q` se adapta sola. `?stats=1` muestra FPS, draw calls, nivel de calidad y expone `window.__vatio` para perfilar. `?merge=0` desactiva la fusión de geometría (para comparar) |
| `?mockchat` | `ui/chat/client.ts` | chat con respuestas locales (`mockChat.ts`), sin servidor |
| `?voicedemo=1` (+ `?phase`, `?mood`, `?card`, `?mic=err`) | `voice/VoiceButton.tsx`, `voice/VoiceStage.tsx` | QA del modo voz sin micrófono ni servidor de voz |
| `?ask=<pregunta>` | `ui/chat/ChatDrawer.tsx` | abre el chat y envía esa pregunta a los 0,9 s |

`scripts/shot.sh <url> <png>` captura una URL con Chromium headless (WebGL por software). Para capturar el edificio usar `?intro=0&cam=building`.

---

## 1. Estructura de una pantalla (qué se monta y dónde)

```
main.tsx
 ├─ /bi*  →  bi/BiApp.tsx  ──────────────────────────  TABLERO BI  (vista independiente)
 └─ resto →  App.tsx
              ├─ <Scene/>  (scene/Scene.tsx)  ────────  VISTA 3D     (canvas WebGL, fondo)
              ├─ <PortfolioMap/> (sites/PortfolioMap.tsx)  MAPA DE TIENDAS (carga diferida)
              └─ <Hud/>    (ui/Hud.tsx)       ────────  overlay HTML encima (pointer-events-none)
                    ├─ <UnifilarView/>  (ui/unifilar/)   VISTA UNIFILAR (solo se ve si useUI.view==='unifilar')
                    ├─ <TopBar/> <Legend/> <LeftPanel/> <EquipmentPanel/> <Dock/>   DASHBOARD (HUD)
                    ├─ <ChatDrawer/>   (ui/chat/)        chat escrito con el agente
                    ├─ <VoiceStage/>   (voice/)          modo conversación (mascota Sol)
                    └─ <AttentionHeader/> <ErrorState/> <DemoTour/>
```

**Vocabulario de este mapa.** El pedido original habla de «dashboard, diagrama y vista 3D». En este repo eso es:

| Término | Qué es en el código |
|---|---|
| **Mapa de tiendas** | `web/src/sites/**`. Es la pantalla inicial (`useUI.screen === 'map'`). |
| **Vista 3D** | `web/src/scene/**` (el edificio, la cámara, los flujos). Se muestra en `screen === 'site'` y `view === 'building'`. |
| **Diagrama** | el **diagrama unifilar** animado: `web/src/ui/unifilar/**`. Se muestra en `screen === 'site'` y `view === 'unifilar'`. |
| **Dashboard** | dos cosas distintas: **(a) el HUD** = paneles Resumen/Recomendaciones/Equipo/reloj sobre el 3D (`ui/hud/**`); **(b) el Tablero de BI** de la ruta `/bi` (`bi/**`). Se mapean por separado. |
| Transversales | chat (`ui/chat/**`) y voz (`voice/**`): no son vistas, son capas encima. |

---

## 2. Mapa por vista

> Convención de las tablas: **Propios** = archivos que solo esa vista usa (editar libremente). **Compartidos** = los usan varias vistas (ver §3 antes de tocar). **Datos** = qué campos del contrato lee.

### 2.0 Mapa de tiendas — `web/src/sites/**`

| Archivo | Responsabilidad |
|---|---|
| `PortfolioMap.tsx`, `leaflet.ts` | Vista inicial, selección y vuelo. Mosaicos de OpenStreetMap con filtro oscuro y CARTO opcional. Si faltan mosaicos, conserva la lista y muestra un aviso. |
| `PortfolioPanels.tsx`, `MapMarkers.tsx` | Totales, ranking, ficha, marcadores y agrupación de Lima. |
| `model.ts`, `sites.css` | Etiquetas, geometría, estilos, foco de teclado y movimiento reducido. |

`store.ts` distingue `screen: 'map' | 'site'`, con `siteId`, `mapFocus {siteId, enter, nonce}` y `mapHighlightIds`. `focusSite` acerca el mapa. Con `openSite`, `PortfolioMap` llama a `enterSite` al terminar el vuelo. `showPortfolio(ids?)` vuelve al mapa y `clearMapFocus` cancela el foco. Los parámetros `site, select, finding, view, tab, welcome, intro, hudstate, left, playing` abren directamente una tienda. `welcome` se conserva como parámetro de enlace. `nav.ts` lleva `?site=<id>` en los enlaces con el BI. Origen de las cifras en `02` §3c y decisiones en `docs/10` §8.

### 2.1 Vista 3D — `web/src/scene/**`

**Montaje:** `App.tsx` → `import { Scene } from './scene/Scene'`. (`scene/index.ts` es un barril que **nadie importa**; puedes ignorarlo.)

**La escena es una hoja del grafo:** ningún archivo de `ui/`, `bi/` ni `voice/` importa de `scene/`. Se comunica con el resto **solo** por los stores (`store.ts`, `data/useDataset.ts`) y por `theme.ts`. Eso la hace la vista más aislada.

| Rol | Archivo | Qué hace |
|---|---|---|
| Raíz | `scene/Scene.tsx` | `<Canvas frameloop="never">`, cámara, `FrameDriver` (bucle propio: tope de 90 fps y pausa total con la pestaña oculta, en el mapa o 0,9 s después de que el unifilar tapa la escena), `AdaptiveQuality`, `Precompile` (compila los shaders en reposo), aplica `?hour/?select/?hl…`. `App.tsx` carga este chunk aparte (`lazy`) y lo monta en reposo tras el mapa. |
| Rendimiento | `scene/quality.ts`, `scene/merge.ts`, `scene/raycast.ts` | `quality.ts`: escalera de calidad (resolución → AO → resolución mínima) que baja si el cuadro se sostiene lento y **vuelve a subir** si sobra holgura; en GPU integradas de Intel arranca ya sin AO. `merge.ts`: fusiona las mallas estáticas idénticas de un `Part`/`StaticBatch` en una sola (de 526 a 312 draw calls en el pase principal, de 169 a 100 en sombras; el contorno de selección vuelve a dibujar toda la escena, así que gana lo mismo). |
| Motor de estado | `scene/live.ts` | `Sim` (se ejecuta antes que todo, prioridad -100): cada frame calcula `live[id]` = kW suavizado a la hora del reloj, color de la rampa, atenuación/hover/selección/resaltado; y `env` (hora, atmósfera, precio). **Aquí se traducen los datos a visuales.** |
| Geometría y posiciones | `scene/layout.ts` | Medidas del edificio (`W,D,H,FLOORS`), `PARTS` (caja, ancla de etiqueta y ángulo de cámara **por id de equipo**), `ZONES` (poses de cámara), `FLOWS` (cables animados). |
| Cámara | `scene/CameraRig.tsx` | intro cinematográfica, `cameraRequest` → vuelos, órbita, reposo. |
| Edificio | `Building.tsx`, `Glass.tsx`, `textures.ts`, `hooks.ts` | pisos, atrio, núcleo, fachada de vidrio, luminarias por piso. |
| Equipos | `RoofEquipment.tsx` (chillers, UMAs, bombas, VM), `Yard.tsx` (patio: trafos, celda, generador, poste), `Fan.tsx` | un objeto 3D por equipo; se enlazan por el id de `PARTS`. |
| Interacción | `Part.tsx` (`<Part id>`: hover/clic/emisivo, registro `meshRegistry`), `Effects.tsx` (bloom, contorno de selección), `Labels.tsx` (etiquetas HTML flotantes) | |
| Energía | `Flows.tsx` | partículas por los cables, velocidad ∝ kW del nodo. |
| Entorno | `World.tsx`, `atmosphere.ts` | suelo, vecinos, cielo/luz según la hora. |
| Utilidades | `palette.ts` (easing, `heatColor`, `rng`), `params.ts` (querystring) | |

**Datos que consume** (todos vía `useDataset`/`useUI`, nunca por `fetch` propio):

| Dato | De dónde | Para qué |
|---|---|---|
| `profiles[id].weekday / weekend` (24 valores kW) | `profiles.json` | **toda la animación**: el kW de cada equipo a la hora del reloj se interpola de aquí. **No usa `hourly.json`.** |
| `byId[id].parentId`, `kind`, `ratedKva` | `catalog.json` (copiado de `shared/catalog.json`) | equipos sin medidor (`measured:false`) se calculan **sumando sus hijos**; los transformadores se escalan por `ratedKva × 0,9`; la cadena eléctrica resaltada sube por `parentId`. |
| `summary.money.marginalPricePerKwhPEN` | `summary.json` | modo `metric='cost'` (S/ por hora = kW × precio). |
| `useUI`: `hour, dayType, metric, selectedId, hoveredId, highlightIds, cameraRequest, view` | `store.ts` | estado de interacción. Escribe `select()`, `hover()`, `flyTo()`. |
| `heatHex`, `fmtNum` | `theme.ts` | rampa fría→caliente y formato. |

**Contratos que rompen la escena si cambian (revisar juntos):**
1. **Cada `id` de `shared/catalog.json` debe tener entrada en `PARTS`** (`scene/layout.ts`) y un objeto 3D con `<Part id="…">`. Un equipo nuevo en el catálogo sin `PARTS` queda sin cámara/etiqueta. Los pisos usan ids `light-1..light-4` (se generan en bucle al final de `layout.ts`).
2. **Zonas válidas** (`ZONES`): `building, roof, yard, tech-room, floor-1…floor-4`. El agente y la voz las piden por nombre (`go_to_zone`, `UiAction.zone`). Si añades una zona, súmala también en `server/src/agent/tools.ts` (`zoneId`) y en el texto de `server/src/agent/prompt.ts`.
3. La rampa de calor vive en `theme.ts` (`HEAT_STOPS`) y la reutilizan Legend, unifilar y `palette.ts`. Cambiarla recolorea 3D + unifilar + leyenda a la vez.
4. **Fusión de geometría (`merge.ts`).** Dentro de un `<Part>` o de un `<StaticBatch>` las mallas opacas con el mismo material se funden en una al montar; las originales salen del grafo. Por eso: (a) una malla que **se mueve o cambia de material en `useFrame`** debe llevar `userData={{ noMerge: true }}` (ella o un ancestro): hoy el rotor de `Fan` y la lámpara del generador; (b) un material que anima otro código debe marcarse `material.userData.dynamic = true` (como `useTintMaterial`); (c) no se fusionan instanciadas, transparentes, multimaterial, invisibles ni shaders propios; (d) para ver el resultado sin fusión usa `?merge=0`. Si un objeto nuevo «desaparece» o no se anima, empieza por ahí. Verificado píxel a píxel con y sin fusión en 8 cámaras (≤ 0,04 % de píxeles con diferencia).

**Cómo actualizar sin tocar otra vista:** edita solo `web/src/scene/**`. Si necesitas un dato nuevo, añádelo **al final** de `live.ts` leyendo `useDataset.getState()`; no importes componentes de `ui/`.

**Modo atención.** `scene/attention.ts` selecciona hasta tres hallazgos con mayor ahorro directo y elige sus anclas. `AttentionLayer.tsx` proyecta los carteles y llama a `showFinding` al abrir el detalle. `AttentionHeader.tsx` muestra el ahorro, los accesos a recomendaciones y exploración, y el aviso de demostración en tiendas sin datos propios. Esc cierra el detalle y devuelve la cámara a la vista general. `attentionMode` vive en `store.ts`. Ver `docs/10` §8.

---

### 2.2 Diagrama — Vista unifilar — `web/src/ui/unifilar/**`

**Montaje:** `ui/Hud.tsx` renderiza `<UnifilarView/>`; el componente se muestra/oculta según `useUI.view`. Atajos: tecla `2` (unifilar) / `1` (edificio), `?view=unifilar`, o el agente con `set_view`.

| Archivo | Qué hace |
|---|---|
| `unifilar/Unifilar.tsx` (688 líneas) | La vista: SVG con nodos, tubos con flujo animado, leyenda, hover/clic, tooltips. Calcula el kW de cada nodo a la hora del reloj desde `profiles` (`sampleProfileKw`) y estima nodos sin medidor sumando hijos (`buildEffectiveFlowMap`). |
| `unifilar/layout.ts` | `computeUnifilarLayout(topology)`: posiciona nodos por `level` en columnas (`LEVEL_LABELS` 0 Red · 1 Llegada · 2 Transformadores · 3 Tableros · 4 Equipos · 5 Esenciales), parte ramas grandes en 2 sub-columnas, traza aristas ortogonales. |
| `unifilar/icons.tsx` | un icono SVG por `EquipmentKind`. |
| `unifilar/unifilar.css` | estilos propios. |

**Datos que consume:** `topology` (`topology.json`: `nodes[{id,label,sublabel,kind,level,equipmentId}]` + `edges[{from,to}]`), `profiles`, `byId`, `summary`; del store `view, hour, dayType, selectedId`. Textos en lenguaje llano vienen de `ui/plainNames.ts`.

**Origen del grafo:** `pipeline/export_series.py::topology_json()` lo **deriva de `parentId` del catálogo** y añade a mano la arista `tta-emergency → tge`. Cambiar el árbol eléctrico = editar `shared/catalog.json` y regenerar (ver `02-mapa-datos.md` §6).

**Acoplamientos con el HUD (importante):** `Unifilar.tsx` importa constantes de layout de otros archivos para no taparse con los paneles:
`CHAT_W, EDGE, LEFT_W` ← `ui/hud/model.ts`; `EQUIP_PANEL_W` ← `ui/hud/EquipmentPanel.tsx`; `useHud` ← `ui/hud/layout.ts`; `plainName/plainShort/plainDescription/technicalTag` ← `ui/plainNames.ts`. Si cambias el ancho de un panel del HUD, el unifilar se reacomoda: verifícalo.

**Efecto lateral conocido:** con `view==='unifilar'`, `Hud.tsx::useAutoCollapse` pliega el panel izquierdo y `Scene.tsx::FrameDriver` pausa el render 3D. No lo rompas al editar la vista.

**Cómo actualizar sin tocar otra vista:** edita solo `ui/unifilar/**`. Para renombrar un equipo en el diagrama edita `ui/plainNames.ts` (compartido con `EquipmentPanel` y `ChatDrawer`: el cambio también se verá ahí, y es lo deseado).

---

### 2.3 Dashboard (a) — HUD sobre el 3D — `web/src/ui/hud/**` + `ui/Hud.tsx`

Es la capa de paneles. **Todos los componentes de `ui/hud/` se montan desde `ui/Hud.tsx`**, que además contiene: parámetros de URL, reloj (`useClock`, un solo bucle `requestAnimationFrame`), atajos de teclado (`Espacio`, `←/→`, `Esc`, `1/2`, `/`, `V`), auto-plegado del panel izquierdo y sincronía de pestañas.

| Panel (qué ve la persona) | Archivo(s) | Datos |
|---|---|---|
| **Barra superior**: marca, «← Todas mis tiendas», sede, selector de vista, chat y voz | `hud/TopBar.tsx` (exporta `BrandMark` y `LensSelector`, que también usa el BI: la misma barra en las tres lentes) | `siteId` y catálogo de tiendas |
| **Resumen** (panel izquierdo, pestaña 1): gasto mensual, ahorro al año, «dónde se va la energía» | `hud/LeftPanel.tsx` → `hud/Overview.tsx` (+ `charts.tsx::DayStrip`) | `summary.money/energy/savings/topEquipment`, `findings` (categoría `datos`) |
| **Recomendaciones** (pestaña 2): lista + detalle | `hud/Findings.tsx` (+ `Simulator.tsx`, `charts.tsx::HourlyChart`) | `findings[]` (ya reescritos con `plainFinding`), `FindingChart` |
| **Equipo** (panel derecho al hacer clic) | `hud/EquipmentPanel.tsx` (+ `charts.tsx::DaySpark/MonthBars`) | `byId`, `profiles`, `monthly`, `summary`, `findings` relacionados |
| **Reloj** (dock inferior) | `hud/Dock.tsx` | `model.groupSeries()` (curva apilada de fondo, sale de `profiles`), `summary.energy.storeOpenHours`, `useUI.hour/playing/speed/dayType` |
| **Leyenda** de la rampa | `hud/Legend.tsx` | `theme.ts::HEAT_STOPS` |
| **Cabecera del modo atención** y aviso de demostración | `hud/AttentionHeader.tsx` | `summary.savings`, `findings`, `siteId` |
| **Estados** de carga/error | `hud/States.tsx` | `useDataset.status/error` |
| **Recorrido automático** `?demo=1` | `ui/demo.tsx` | llama las mismas acciones que una persona; las cifras salen del dataset |

**Piezas internas del HUD (compartidas entre sus paneles):**

| Archivo | Contiene | Quién más lo usa |
|---|---|---|
| `hud/model.ts` | `useModel()` (modelo memoizado del dataset), constantes de medidas (`EDGE, LEFT_W, CHAT_W, TOP_H, PANEL_TOP`), etiquetas en lenguaje llano (`GROUP_LABEL, KIND_LABEL, ZONE_LABEL, CATEGORY_LABEL`, `CONFIDENCE_LABEL`, `EFFORT_LABEL`), `simSpecFor()` (qué simulador corresponde a cada hallazgo, **por regex sobre id+título**), `sortFindings`, `savingKind`, `spikeMonths` | `unifilar/Unifilar.tsx`, `voice/VoiceStage.tsx`, `ui/demo.tsx` |
| `hud/layout.ts` | `useHud` (pestaña, plegado, `advanced`) | `unifilar/Unifilar.tsx`, `voice/VoiceStage.tsx`, `ui/demo.tsx` |
| `hud/kit.tsx` | primitivas: `Disclosure` (el único plegable), `Segmented`, `Chip`, `Dot`, `IconButton`, `AnimatedNumber`, `Skeleton`, `smoothPath`, `niceMax`, `useElementWidth`, `useViewport`, `cx` | **BI (`bi/*`) y voz (`voice/*`)** |
| `hud/charts.tsx` | gráficos SVG hechos a mano: `HourlyChart`, `DayStrip`, `DaySpark`, `MonthBars`, `ArcGauge` | solo HUD |
| `hud/findingCopy.ts` | re-exporta `findingCopy` de `shared/findingCopy.ts` | — |
| `ui/hud.css` | clases `.glass`, etc. | **también el BI** (`bi/BiApp.tsx` lo importa) |

**Reglas de diseño que el HUD debe respetar** (de `docs/10-simplificacion-y-flujo-mvp.md`): máximo 3 cifras visibles por panel; todo lo demás tras `Disclosure` («Ver más detalle»); cero jerga sin traducir (kVArh, HP/HFP, TG-TR2…) en el texto por defecto; dinero `S/ 12 345` sin IGV; color *volt* (`#c8f33c`) solo para ahorro/acción principal; un botón principal por panel; nada compite con el edificio.

**Cómo actualizar un panel sin tocar otro:** cada panel es un archivo; edita solo ese. Si necesitas una etiqueta/constante nueva, **añádela** a `model.ts` (aditivo). No cambies la firma de `kit.tsx` (la usan BI y voz).

---

### 2.4 Dashboard (b) — Tablero de BI (`/bi`) — `web/src/bi/**`

Módulo independiente (se carga con `lazy`). Se puede **quitar entero** sin afectar el edificio: borrar `web/src/bi/`, `shared/bi.ts`, `server/src/bi/` y la línea `registerBi(...)` de `server/src/app.ts`.

| Archivo | Qué hace |
|---|---|
| `bi/BiApp.tsx` | Pantalla: KPIs + «panorama» (gráficos por defecto) + Analizador + «Mi tablero» (guardado en `localStorage`, clave `vatio-bi-tablero`). Carga `api.summary()`, `api.catalog()` y pide los gráficos a `/api/bi/chart`. |
| `bi/Analyzer.tsx` | Caja para pedir un gráfico en español y ajustarlo («ahora en soles»); controles de métrica/agrupación. |
| `bi/BiChart.tsx` | Render SVG de `BiChart` (línea/barras) y `BiTable`. |
| `bi/api.ts` | `biApi.ask(prompt, base?)`, `biApi.spec(spec)`, `biApi.health()` → `/api/bi/*`. |

**Datos:** **no usa `useDataset`.** Lee `summary` y `catalog` con `data/api.ts` y todo lo demás lo arma el **servidor** (`server/src/bi/charts.ts` sobre `hourly.json`). Contrato: `shared/bi.ts` (`BiChartSpec` → `BiChartResponse`).

**Dependencias compartidas (al editarlas, el BI se mueve):** `ui/hud/kit.tsx` (`Segmented, cx, AnimatedNumber, niceMax, useElementWidth`), `ui/hud/TopBar.tsx` (`BrandMark`, `LensSelector`), `theme.ts` (`GROUP_COLOR, fmt*`), `ui/hud.css`, `data/api.ts`.

**Cómo actualizar sin tocar otra vista:** edita `bi/**`. Un tipo de gráfico nuevo exige tocar el contrato: `shared/bi.ts` + `server/src/bi/charts.ts` (zod `biSpecSchema`) + `server/src/bi/rules.ts` (respaldo sin IA) + `bi/BiChart.tsx`.

---

### 2.5b El mes como eje común (transversal a las 4 vistas)

**Una sola regla:** el mes se cambia **solo** con `selectMonth(month|null)` (`web/src/data/useDataset.ts`). Escribe `useUI.month` **y** reemplaza `useDataset.profiles` por el día típico de ese mes (`buildMonthProfiles(hourly, month)` de `shared/months.ts`); `profilesAll` guarda el de todo el periodo. Como 3D (`scene/live.ts`), unifilar, reloj y panel de equipo ya leían `profiles`, **siguen solos**. Necesita `useDataset.hourly` (llega en 2.º plano): hasta entonces los chips de mes están deshabilitados.

| Pieza | Archivo | Qué hace con el mes |
|---|---|---|
| Selector (chips + mini barra de recibo) | `ui/hud/Dock.tsx` | llama `selectMonth`; teclado ←/→ dentro del grupo |
| Resumen del mes (3 cifras + frase por reglas) | `ui/hud/Overview.tsx` | `useMonthFacts()`; con `month = null` queda como antes |
| Cifras por mes (kWh, S/, %) | `ui/hud/model.ts` | `useModel()` reacciona al mes; `costPEN` usa el precio marginal de ese mes |
| Panel de equipo | `ui/hud/EquipmentPanel.tsx`, `charts.tsx::MonthBars` | «Un día típico de {mes}»; clic en una barra = elegir ese mes; enlace al tablero |
| Precio del modo «Costo» y rampa de calor | `scene/live.ts`, `ui/unifilar/Unifilar.tsx` | precio del mes; referencias de escala desde `profilesAll` |
| Barra superior de tres lentes | `ui/hud/TopBar.tsx` | `Edificio 3D · Diagrama · Tablero` (el tercero navega con `nav.ts`) + etiqueta «· {Mes}» |
| URL ↔ mes | `ui/Hud.tsx`, `web/src/nav.ts` | lee `?month=`; `writeMonthToUrl` al cambiar; `hrefToBi` / `hrefToBuilding(ctx, { view, assistant })` / `hrefToPortfolio` llevan tienda, mes, equipo, hora y día; `?voice=1` y `?chat=1` abren la voz o el chat al llegar al 3D desde `/bi`; `rememberPortfolioReturn` / `takePortfolioEquipment` recuperan el equipo al volver del mapa a la misma tienda (2026-12-05, `docs/10` §11) |
| Chat y voz | `ui/chat/session.ts`, `ui/uiActions.ts` | el contexto lleva `month`; la acción `set_month` llama `selectMonth` |
| Tablero `/bi` | `bi/BiApp.tsx`, `MonthStrip.tsx`, `MonthStory.tsx`, `buildingLink.tsx`, `bi.css` | mismo selector de lentes, mismo mes (`readNavContext`), gráfico «el consumo casi no cambió y el recibo sí», KPIs del recibo del mes, «Ver en el edificio →» |

El BI **sigue sin usar `useDataset`**: comparte con el edificio solo el contrato (`shared/months.ts`, `shared/bi.ts`) y `web/src/nav.ts`.

### 2.5c Explicar el recibo y respuesta confiable (2026-12-05)
- **Cascada del recibo:** cálculo en `shared/billBridge.ts` (`buildBillBridge`, `bridgeSentence`, `bridgeHeadline`); hook `useBillBridge` en `web/src/data/useDataset.ts`; gráfico `web/src/bi/BillBridgeChart.tsx` (usado por `MonthStory.tsx`, `/bi`); `MiniBridge` en `web/src/ui/hud/Overview.tsx` (Resumen del edificio, tres filas + «Ver cómo se calcula →»).
- **Chat:** «Ver fuentes (N)» y chip «Explícamelo más simple» en `web/src/ui/chat/ChatDrawer.tsx` (`source` viaja en `tool_start`, guardado en `chatStore.ts`); la frase del chip vive en `shared/chatPrompts.ts`.
- **Ficha de recomendación:** «Cómo lo comprobaremos» y «Copiar orden para Operaciones» en `web/src/ui/hud/Findings.tsx` (textos en `shared/findingCopy.ts`).
- **Resumen en 30 s:** `web/src/ui/briefing.tsx` (store propio, botón en `hud/AttentionHeader.tsx`, montado en `ui/Hud.tsx`). `?briefing=N` lo abre en el paso N.
- **Rótulo de costo estimado:** `shared/chartCopy.ts`, aplicado en `BiChart.tsx`, `Analyzer.tsx`, `BiApp.tsx` (`ChartCard`), `ChatChart.tsx` y `ChartEditorModal.tsx`.

### 2.5 Capas transversales (no son vistas, pero comparten estado con ellas)

**Chat — `web/src/ui/chat/**`**
`ChatDrawer.tsx` (cajón) · `chatStore.ts` (mensajes) · `session.ts` (envío, cancelación; lo usan **el chat y la voz**) · `client.ts` (SSE hacia `POST /api/chat`; con `?mockchat` usa `mockChat.ts`) · `markdown.tsx` (render mínimo) · `mockChat.ts` (respuestas locales).
Los eventos `ui` del agente se aplican en `ui/uiActions.ts::applyUiAction`, que **escribe en `useUI`** y por eso mueve el 3D, abre un hallazgo o navega entre tiendas (`open_site {siteId}`, `show_portfolio {siteIds?}`). El chat envía `siteId` y la vista actual (`map`, `building` o `unifilar`). **Es el único punto por donde el agente controla las vistas**: un nuevo tipo de `UiAction` se agrega en `shared/types.ts` + `uiActions.ts` (el `default: never` obliga a cubrirlo) + `server/src/agent/tools.ts`.

**Voz — `web/src/voice/**`**
`engine.ts` (ciclo de conversación) · `listener.ts` + `public/vatio-capture.worklet.js` (micrófono → transcripción Sol) · `speaker.ts` (reproduce PCM) · `conductor.ts` (sincroniza frases y acciones de pantalla) · `voiceStore.ts` · `VoiceStage.tsx` (1088 líneas: escenario, subtítulos, tarjeta de cifras) · `Mascot.tsx` (mascota) · `VoiceButton.tsx` · `voice.css`. Importa del HUD: `hud/kit`, `hud/layout`, `hud/model` (constantes), `hud/EquipmentPanel` (`EQUIP_PANEL_W`). Detalle del contrato en `docs/11-voz-sol.md`.

---

## 3. Radio de impacto — los archivos que NO debes editar a la ligera

**Quién importa a quién** (calculado del grafo real). Si editas la columna izquierda, **verifica las vistas de la derecha**.

| Archivo compartido | Lo usan | Riesgo |
|---|---|---|
| `web/src/store.ts` (`useUI`) | scene, hud, unifilar, chat, voz, demo | **Alto.** Cambiar/renombrar un campo rompe todas las vistas. Solo cambios **aditivos**. |
| `web/src/data/useDataset.ts` | scene (`live.ts`, `CameraRig`, `Labels`), hud, unifilar, chat, demo. **No** BI ni voz. | **Alto.** Aquí se aplica `plainFinding` a los hallazgos al cargar. |
| `web/src/theme.ts` | scene, hud, unifilar, chat, **BI** | Medio. Rampa de calor + formateadores (`fmtPEN`, `fmtKw`…). |
| `web/src/ui/hud/kit.tsx` | hud, **BI**, **voz** | Medio. Primitivas UI. |
| `web/src/ui/hud/model.ts` | hud, unifilar, voz, demo | Medio. Constantes de layout + etiquetas. |
| `web/src/ui/hud/layout.ts` (`useHud`) | hud, unifilar, voz, demo | Medio. |
| `web/src/ui/hud/EquipmentPanel.tsx` | exporta `EQUIP_PANEL_W`, `selectEquipment`, `closeEquipment` que usan Dock, unifilar, voz, demo, `Hud.tsx` | Medio. |
| `web/src/ui/plainNames.ts` | EquipmentPanel, unifilar, ChatDrawer | Bajo (cambio buscado: nombres uniformes). |
| `web/src/ui/uiActions.ts` | chat (`session.ts`), voz (`engine.ts`) | Alto para el agente: es la compuerta de acciones. |
| `web/src/ui/hud.css`, `web/src/index.css` | HUD **y BI** (`hud.css`); todo (`index.css`: tokens) | Medio. |
| `shared/types.ts` | web (≈ 20 archivos), server, voz | **Alto.** Solo cambios aditivos (regla escrita en la cabecera del archivo). |
| `shared/findingCopy.ts` | `useDataset.ts` (web) y `server/src/dataset.ts` | Medio. Redacción de las 7 recomendaciones. |

**Matriz «si edito X, ¿qué vistas se afectan?»**

| Edito… | 3D | Unifilar | HUD | BI | Chat/Voz |
|---|:-:|:-:|:-:|:-:|:-:|
| `scene/**` | ✔ | – | – | – | – |
| `ui/unifilar/**` | – | ✔ | – | – | – |
| `ui/hud/<panel>.tsx` (Overview, Findings, EquipmentPanel, Dock, AttentionHeader…) | – | – | ✔ | – | – |
| `ui/hud/kit.tsx` | – | – | ✔ | ✔ | ✔ (voz) |
| `ui/hud/model.ts` constantes de ancho | – | ✔ | ✔ | – | ✔ (voz) |
| `ui/plainNames.ts` | – | ✔ | ✔ (EquipmentPanel) | – | ✔ (chat) |
| `bi/**` | – | – | – | ✔ | – |
| `theme.ts` rampa `HEAT_STOPS` | ✔ | ✔ | ✔ (Legend) | – | – |
| `store.ts` campo nuevo (aditivo) | opcional | opcional | opcional | – | opcional |
| `shared/findingCopy.ts` | – | – | ✔ | – | ✔ (agente lo ve igual) |

---

## 4. Datos que cada vista pide (resumen cruzado)

`useDataset.load()` baja **8 JSON** en paralelo (+ `/api/health`): `catalog, profiles, monthly, bills, findings, summary, topology` y, **en segundo plano**, `hourly` (el más pesado, ≈ 0,7 MB).

| JSON | 3D | Unifilar | HUD | BI | Notas |
|---|:-:|:-:|:-:|:-:|---|
| `catalog` (`byId`) | ✔ | ✔ | ✔ | ✔ (lista de equipos) | árbol y metadatos |
| `profiles` | ✔ (**todo**) | ✔ | ✔ | – | día típico por equipo |
| `summary` | ✔ (precio) | ✔ | ✔ | ✔ (KPIs) | KPIs de portada |
| `findings` | ✔ (modo atención) | – | ✔ | – | también lo lee el agente |
| `monthly` | – | – | ✔ (EquipmentPanel) | – | |
| `topology` | – | ✔ | – | – | solo el unifilar |
| `hourly` | – | – | **nadie** | vía servidor | la web lo guarda en el store pero ningún componente lo lee; lo usan simulador, agente y BI **en el servidor** |
| `bills` | – | – | **nadie** | – | idem: solo el servidor (`get_bill`, `power_factor_fix`) |

El mapa combina el catálogo `shared/sites.ts` con `summary` y `findings` de la muestra cuando están disponibles.

> Dato útil: **agregar un campo al JSON no rompe la web** si es opcional; la web ya tolera campos extra del resumen (`model.ts::extras`). Quitar o renombrar uno **sí** la rompe.

---

## 5. Recetas rápidas

| Quiero… | Edito | Y también reviso |
|---|---|---|
| Cambiar el color/brillo de un equipo en el 3D | `scene/live.ts` (`t`, `ref`) o `theme.ts::HEAT_STOPS` (si es la rampa) | Legend y unifilar usan la misma rampa |
| Mover un equipo en la maqueta o su ángulo de cámara | `scene/layout.ts` (`PARTS`) | el objeto 3D en `Yard.tsx`/`RoofEquipment.tsx`/`Building.tsx` |
| Añadir un equipo nuevo | `shared/catalog.json` → `scene/layout.ts` (`PARTS`) + objeto 3D → `ui/plainNames.ts` → `unifilar/icons.tsx` si es un `kind` nuevo → regenerar datos (`npm run data:sample`) | `server/src/agent/prompt.ts` lista los equipos en modo voz (se arma sola desde el catálogo) |
| Cambiar el texto de una recomendación | `shared/findingCopy.ts` (**no** `pipeline/findings.py`, que se sobrescribe) | `docs/10` regla de lenguaje llano |
| Cambiar cifras de una recomendación | `pipeline/findings.py` y regenerar | ver `02-mapa-datos.md` |
| Ajustar el ancho de un panel | `ui/hud/model.ts` (`LEFT_W`, `RIGHT_W`, `CHAT_W`) o `EQUIP_PANEL_W` | unifilar y VoiceStage dependen de esas constantes |
| Nuevo control «avanzado» | condicionar con `useHud((s) => s.advanced)` | `?advanced=1` |
| Nueva acción del agente sobre la pantalla | `shared/types.ts` (`UiAction`) → `ui/uiActions.ts` → `server/src/agent/tools.ts` | tests `server/test/agent-voice.test.ts` |
| Nuevo gráfico del BI | `shared/bi.ts` → `server/src/bi/charts.ts` + `rules.ts` → `web/src/bi/BiChart.tsx` | `server/test/bi.test.ts` |

## 6. Cómo verificar que no rompiste nada

```bash
npm run build -w web          # tsc -b + vite build (tipos de TODA la web)
npm run lint -w web           # oxlint
npm run dev:sample            # abrir http://localhost:5173 y recorrer: ?demo=1, tecla 2 (unifilar), clic en un equipo, /bi
```

La web **no tiene tests automáticos**; la verificación es el build + el recorrido `?demo=1` + abrir `/bi`. Capturas: `scripts/shot.sh`.
