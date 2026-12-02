# Simplificación de la interfaz y flujo MVP de la demo

> **Por qué:** el criterio del sponsor es la **claridad de las recomendaciones para alguien sin conocimientos técnicos**. La primera versión mostraba demasiado a la vez (en una sola pantalla había ≈ 40 cifras). Esta guía es el contrato de la segunda versión: todos los que toquen `web/src/ui/**` la siguen.

## 1. Reglas de oro

1. **Una pantalla = un mensaje.** Cada panel responde una sola pregunta de la gerencia.
2. **Máximo 3 cifras visibles por panel** al abrirlo. Todo lo demás va tras un botón «Ver más detalle» (plegado por defecto).
3. **Cada recomendación se lee en 10 segundos** y siempre en este orden: **qué pasa → cuánto ahorra (S/ al año) → qué hacer → qué tan seguros estamos**.
4. **Cero jerga sin traducir.** Prohibido en texto visible por defecto: kVArh, kVAr, factor de potencia, HP/HFP, BRG, TG-TR2, «demanda máxima», «peaje», «pliego», «cos φ». Usar: «hora punta (18 a 23 h, cuando la luz es más cara)», «el pico de potencia que se cobra cada mes», «energía reactiva → cargo extra por mal aprovechamiento». Los nombres técnicos viven en el plegable de detalle.
5. **Una sola forma de decir las cosas** (consistencia): dinero `S/ 12 345` (sin IGV, se dice una vez en el resumen y no se repite en cada cifra); potencia `77 kW`; energía `478 MWh`; porcentaje `49 %`; confianza `Alta | Media | Baja` (una sola etiqueta, no barras + chip + párrafo); esfuerzo `Fácil | Moderado | Difícil` en lugar de «bajo/medio/alto».
6. **Color con significado fijo:** *volt* (`#c8f33c`) = dinero que se ahorra y la acción principal; ámbar/rojo = problema; azul frío = información neutra. No usar volt para decorar.
7. **Un solo botón principal por panel** (relleno volt). El resto, botones discretos.
8. **Nada compite con el edificio 3D:** los paneles ocupan lo mínimo (≈ 320 px) y el reloj va compacto.

## 2. Flujo MVP de la demo (60 s y también la demo en vivo de 4 min)

La historia es la de una gerente que abre Vatio por primera vez. Cada paso tiene **un objetivo, una acción y lo que debe verse**; la página debe permitirlo **sin atajos ni URLs especiales**.

| # | Paso (≈ s) | Acción de la persona | Lo que debe verse (y nada más) |
|---|---|---|---|
| 1 | **Bienvenida** (0–6) | Abrir la página | Una tarjeta: «Tu tienda gasta **S/ 107 646 al mes** en luz. Encontramos cómo ahorrar **S/ 43 900 al año**.» + botón **Ver mi tienda**. (2 cifras, 1 botón.) |
| 2 | **El edificio vivo** (6–14) | (automático) el reloj corre de 7 a 13 h | Edificio 3D que brilla por consumo. Panel izquierdo «Resumen» con **3 cosas**: gasto mensual, ahorro al año y «dónde se va la energía» (3 filas: Aire acondicionado 49 % · Luces 35 % · Otros 17 %). Botón **Ver recomendaciones**. |
| 3 | **Un equipo en lenguaje simple** (14–22) | Clic en el Chiller 1 | Panel derecho: nombre + 1 frase de qué hace, **cuánto consume ahora** (kW y S/ por hora), el día típico en un gráfico, y un enlace a «su recomendación». Estadísticas largas plegadas. |
| 4 | **La recomendación #1** (22–34) | Clic en «Ver recomendaciones» → #1 | Lista corta (título + S/ al año). Al abrir #1: cámara vuela al equipo, se resalta, y el panel muestra **qué pasa / cuánto ahorra / qué hacer (≤ 3 pasos) / confianza**, con el gráfico «hoy vs. propuesto». Evidencias, supuestos y fórmula plegados. |
| 5 | **Pregúntale a Vatio** (34–48) | Escribir (o tocar la pregunta sugerida) «¿Y si arranco los chillers 1 hora más tarde?» | Cajón de chat: respuesta corta (≤ 60 palabras) con **una cifra en soles**, la cámara se mueve y resalta los chillers. 3 preguntas sugeridas máximo. |
| 6 | **Prueba de que se extrajo el plano** (48–55) | Botón de vista «Diagrama unifilar» | El diagrama eléctrico animado, **solo nombres en lenguaje simple + kW**; el resto (ratings, códigos) al pasar el mouse. |
| 7 | **Cierre** (55–60) | Volver a «Edificio 3D» | Edificio completo + «7 recomendaciones · S/ 43 900 al año». |

**Lo que NO es parte del flujo y se oculta por defecto** (queda accesible con `?advanced=1` para el equipo y para el jurado curioso): selector Potencia/Costo, velocidad 0,5×–4×, toggle Lun–Vie/Sáb–Dom, simulador con sliders, panel «Mes a mes», avisos de calidad de datos, fórmulas.

**Qué honestidad se conserva** (1 frase, no una sección): «Lo medido explica ≈ 82 % de lo que factura la concesionaria» — vive en el plegable «Sobre estos datos» del Resumen, con link al hallazgo «ampliar la medición».

**Paso opcional del flujo (desde 2026-12-02): «Mismo consumo, recibo distinto».** Entre el paso 3 y el 4, la persona elige **abril** y luego **setiembre** en el selector de meses del reloj: el edificio, el Resumen y el recibo cambian juntos (abril S/ 75 946 → setiembre S/ 144 261, 1,9 veces; la energía pasó de US$ 39 a 128 por MWh). Detalle en §7.

## 3. Qué se queda, qué se pliega y qué se quita (por componente)

### Resumen (`Overview.tsx`, `LeftPanel.tsx`) — hoy 7 tarjetas → 3 bloques
- **Se queda:** gasto mensual (cifra héroe, 1 línea de contexto), ahorro al año (sin barra de rango, solo «entre S/ 27 900 y S/ 78 100» en una línea gris), «dónde se va la energía» con 3 filas.
- **Se pliega («Ver más»):** pico de potencia vs. contrato, energía con la tienda cerrada, top-5 de equipos, nota del 82 %.
- **Se quita:** gráfico de barras mensual y alerta de setiembre del Resumen (pasa a la recomendación de tarifa), el «aparte hasta S/ 95 mil» (queda en esa recomendación).

### Recomendaciones (`Findings.tsx`)
- **Lista:** una fila = número + título + «S/ X al año». Sin chips de esfuerzo/confianza ni rangos. Primera fila destacada.
- **Detalle:** título, 1 frase (`headline`), tarjeta «Podrías ahorrar S/ X al año» (con «entre A y B» en texto), **Qué pasa** (explicación + gráfico hoy vs. propuesto, solo el gráfico con zoom), **Qué hacer** (máx. 3 pasos), **Qué tan seguros estamos** (una línea: etiqueta de confianza + esfuerzo). Botones: «Ver en el edificio» (principal) y «Preguntar a Vatio».
- **Plegable «Ver detalle técnico»:** evidencias, supuestos, fórmula, inversión/payback, simulador. Un solo plegable, no cuatro.

### Equipo (`EquipmentPanel.tsx`)
- **Se queda:** nombre, qué hace (1 frase), consumo ahora + estado, gráfico del día típico, recomendación relacionada (si existe), botón «Preguntar sobre este equipo».
- **Se pliega («Ver más datos»):** tarjetas de energía/costo/% del total/pico, mes a mes, cadena eléctrica.

### Barra superior (`TopBar.tsx`)
- **Se queda:** marca + nombre de la sede (sin periodo), selector de vista (Edificio 3D | Diagrama unifilar), «Pregúntale a Vatio».
- **Se quita:** selector Potencia/Costo (queda en `?advanced=1`), periodo largo. «Datos de muestra» pasa a un punto discreto con tooltip.

### Reloj (`Dock.tsx`)
- **Se queda:** play/pausa, hora grande, scrubber 0–24 h, píldora Abierta/Cerrada.
- **Se quita:** velocidades y Lun–Vie/Sáb–Dom (quedan con `?advanced=1`), la línea «397 kW en total».

### Chat (`ChatDrawer.tsx`, `chat/*`)
- Estado vacío con **3 preguntas** sugeridas (las del flujo MVP). Respuestas cortas; chips de herramientas discretos («Consultando…»), sin volcar nombres de herramientas.

### Diagrama unifilar (`unifilar/*`)
- Nombres simples + kW; códigos y ratings solo al pasar el mouse; leyenda mínima.

### Bienvenida (`Welcome.tsx`)
- 2 cifras (no 3), 1 botón («Ver mi tienda»), 1 línea de contexto. Sin párrafo largo.

## 4. Propiedad de archivos (para trabajar en paralelo)

> **Nota histórica (2026-12-02):** este reparto («Codex», «Agy», «Coordinador») fue el de la sesión paralela en la que se simplificó la UI; hoy no hay dueños por archivo. Sigue siendo útil como lista de **qué archivos forman cada panel** (ver también `contexto-agente/01-mapa-frontend.md`).

| Dueño | Archivos |
|---|---|
| **Codex** (paneles de contenido) | `web/src/ui/hud/Overview.tsx`, `LeftPanel.tsx`, `Findings.tsx`, `Simulator.tsx`, `Welcome.tsx`, `model.ts` |
| **Agy** (controles, chat, equipo, unifilar) | `web/src/ui/hud/EquipmentPanel.tsx`, `TopBar.tsx`, `Dock.tsx`, `Legend.tsx`, `web/src/ui/chat/**`, `web/src/ui/unifilar/**` |
| **Coordinador** (Claude) | `web/src/ui/Hud.tsx`, `demo.tsx`, `hud/layout.ts`, `hud/kit.tsx`, `hud/charts.tsx`, `ui/hud.css`, `store.ts`, `web/src/data/useDataset.ts`, `shared/findingCopy.ts`, `server/src/dataset.ts` y `server/src/agent/offline.ts` (integración), docs |

Si un dueño necesita un cambio en un archivo ajeno, lo **pide en su reporte** (no lo edita). Se pueden **añadir** archivos nuevos propios.

## 5. Interfaz compartida (para que las piezas encajen sin hablarse)

- `useHud` (en `hud/layout.ts`) añade `advanced: boolean` (se activa con `?advanced=1`; lo lee el coordinador en `Hud.tsx`). Componentes de Agy/Codex lo leen con `useHud((s) => s.advanced)` para mostrar los controles extra.
- `kit.tsx` ya tiene `Disclosure` (plegable): úsenlo para todo «Ver más detalle». No inventen otro.
- Etiquetas de confianza/esfuerzo: usar las exportadas por `model.ts` (`CONFIDENCE_LABEL`, `EFFORT_LABEL`, que Codex añade) en toda la interfaz.

## 7. El mes como eje común (2026-12-02)

**Por qué.** El «día típico» de los 6 meses mezclaba dos regímenes (el aire a las 21:00 pasó de 10 kW en abril a 74 kW en setiembre; las luces nocturnas bajaron de ~30 a ~12 kW desde julio) y escondía lo principal: el consumo casi no cambió pero el recibo se duplicó porque el precio de la energía se triplicó. Elegir un mes enlaza el edificio con **su** recibo.

**Reglas.**
1. **Un solo selector de mes, en el reloj** (`Todo · abr … set`, con una mini barra del recibo de cada mes). «Todo» deja la interfaz **idéntica** a la anterior. El mes elegido se ve siempre junto al nombre de la sede («· Julio») y en la URL (`?month=2026-07`).
2. **El Resumen cuenta el mes con 3 cifras** (recibo sin IGV y cuántas veces el de abril · precio de la energía en US$/MWh y cuántas veces el de abril · pico de potencia con su fecha y hora) más **una frase por reglas**: si el consumo varió < ±12 % y el recibo subió > 25 %, dice que lo que cambió fue el precio de la energía. Sin IA y sin inventar causas: los recibos no explican *por qué* subió el precio y la interfaz lo dice.
3. **El tablero (`/bi`) es otra lente de la misma app**, no otra página: mismo selector de tres lentes en la barra superior (`Edificio 3D · Diagrama · Tablero`), mismo mes, mismo equipo. Los enlaces aparecen **donde la persona ya está mirando algo**: en el panel de un equipo «Ver su consumo mes a mes en el tablero →»; en cada tarjeta del tablero «Ver en el edificio →»; en el Resumen «Comparar mes a mes en el tablero →». Llevan el contexto por la URL (`web/src/nav.ts`) y al volver no hay intro ni bienvenida.
4. **Color comparable entre meses:** la rampa de calor usa de referencia los perfiles de todo el periodo (un mes tranquilo no se «normaliza» para verse igual de caliente que uno cargado).
5. **El agente conoce el mes:** el contexto del chat y de la voz incluye el mes visible; puede cambiarlo (`set_month`), pedir lo que dice el recibo (`get_month_facts`) y comparar días típicos (`get_profile` con `month`).
6. **Honestidad:** lo medido explica ≈ 82 % de lo facturado (aviso en «Ver más»); el día típico de un fin de semana sale de 8–10 días por mes (más ruidoso que el de laborables).

**Verificado (2026-12-02, Chrome real con GPU, datos de muestra):** `?month=` desde la URL, cambio de mes con clic, Resumen de abril/julio/setiembre, panel de equipo («Un día típico de abril»), enlace edificio → tablero → edificio conservando mes y equipo, Analizador abierto desde `/bi?equipment=chiller-1&month=2026-07`, unifilar en setiembre a las 21:00, recorrido `?demo=1` con el paso abril/setiembre, y chat en vivo («¿Por qué subió el recibo en julio?» → responde y mueve toda la interfaz a julio). Pruebas del servidor: 131 pasan.

## 6. Estado (2026-12-02)

**Hecho:** Resumen en 3 bloques, recomendaciones en lista de una línea y detalle en 4 bloques (qué pasa / cuánto ahorra / qué hacer / qué tan seguros estamos) con el resto en «Ver detalle técnico», panel de equipo mínimo, barra superior y reloj compactos, chat con 3 preguntas del flujo, unifilar con nombres simples (códigos solo al pasar el mouse) y recorrido `?demo=1` alineado con el flujo. Los controles extra viven en `?advanced=1`.

**Un solo texto para cada recomendación:** `shared/findingCopy.ts` reescribe en lenguaje llano el título, la frase, la explicación y los pasos de cada hallazgo (por `id`). Lo aplican la web (al cargar datos) y el servidor (`readDataset`), así que la lista, el panel de equipo y el chat llaman igual a cada recomendación. Las cifras y los hechos siguen saliendo de `findings.json`; si el pipeline cambia un hallazgo (o añade uno), hay que revisar este archivo.

**Chat sin conexión:** el planificador (`server/src/agent/offline.ts`) entiende «¿Qué debería hacer primero?» y sus respuestas a las 3 preguntas del flujo tienen ≈ 40–75 palabras.

**Salvedades:**
- Las capturas automáticas (Chromium sin pantalla, render por software) no completan la intro cinematográfica de la escena: para capturar el edificio usar `?intro=0&cam=building`.
- El recorrido `?demo=1` se comprobó paso a paso con capturas, pero no en tiempo real con una GPU: grabar el video con Chrome normal y revisarlo antes de entregar.
- Con `ANTHROPIC_API_KEY` el agente en vivo usa los mismos títulos (los toma de `readDataset`), pero sus respuestas siguen el prompt de `server/src/agent/prompt.ts` (≤ 120 palabras); no se probó en vivo.
