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

| Paso (≈ s) | Acción de la persona | Lo que debe verse |
|---|---|---|
| **Mapa** (0–10) | Abrir la página | Marcadores de las 11 tiendas, gasto mensual y pérdida evitable. Las cifras de demostración están identificadas. |
| **Agente multisede** (10–21) | Escribir «Muéstrame Jockey Plaza» | El mapa se acerca y abre la tienda. |
| **Modo atención** (21–32) | Mirar los tres focos | Edificio atenuado, focos rojos con acción y ahorro anual, y aviso «Tienda de demostración». |
| **Detalle** (32–47) | Pulsar «Ver qué hacer» en el primer foco | La cámara vuela al equipo. Aparecen el problema, el ahorro, la acción y, cuando corresponde, el gráfico. |
| **Cierre** (47–55) | Pulsar Esc | Vuelve la vista general con el ahorro anual y el acceso a las siete recomendaciones. |

El guion de grabación está en `docs/09` §2–3. El recorrido automático `?demo=1` enfoca Jockey Plaza y entra en la piloto. Luego muestra el modo atención, abre un detalle, compara meses y pregunta por el horario del aire.

**Lo que NO es parte del flujo y se oculta por defecto** (queda accesible con `?advanced=1` para el equipo y para el jurado curioso): selector Potencia/Costo, velocidad 0,5×–4×, toggle Lun–Vie/Sáb–Dom, simulador con sliders, panel «Mes a mes», avisos de calidad de datos, fórmulas.

**Qué honestidad se conserva** (1 frase, no una sección): «Lo medido explica ≈ 82 % de lo que factura la concesionaria» — vive en el plegable «Sobre estos datos» del Resumen, con link al hallazgo «ampliar la medición».

**Paso opcional del flujo (desde 2026-12-02): «Mismo consumo, recibo distinto».** En el pitch, desde la piloto, la persona puede elegir **abril** y luego **setiembre** en el selector de meses del reloj: el edificio, el Resumen y el recibo cambian juntos (abril S/ 75 946 → setiembre S/ 144 261, 1,9 veces; la energía pasó de US$ 39 a 128 por MWh). Detalle en §7.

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
- **En la tienda:** «← Todas mis tiendas», nombre de la sede, selector Edificio 3D · Diagrama · Tablero, chat y voz.
- **Se quita:** selector Potencia/Costo (queda en `?advanced=1`), periodo largo. «Datos de muestra» pasa a un punto discreto con tooltip.

### Reloj (`Dock.tsx`)
- **Se queda:** play/pausa, hora grande, scrubber 0–24 h, píldora Abierta/Cerrada.
- **Se quita:** velocidades y Lun–Vie/Sáb–Dom (quedan con `?advanced=1`), la línea «397 kW en total».

### Chat (`ChatDrawer.tsx`, `chat/*`)
- Estado vacío con **3 preguntas** sugeridas (las del flujo MVP). Respuestas cortas; chips de herramientas discretos («Consultando…»), sin volcar nombres de herramientas.

### Diagrama unifilar (`unifilar/*`)
- Nombres simples + kW; códigos y ratings solo al pasar el mouse; leyenda mínima.

### Inicio y modo atención
- El mapa reemplaza a la bienvenida (`Welcome.tsx` quedó sin uso). Al entrar a una tienda aparecen los focos del modo atención. Ver §8.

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

## 6. Estado (2026-12-02)

**Hecho:** Resumen en 3 bloques, recomendaciones en lista de una línea y detalle en 4 bloques (qué pasa / cuánto ahorra / qué hacer / qué tan seguros estamos) con el resto en «Ver detalle técnico», panel de equipo mínimo, barra superior y reloj compactos, chat con 3 preguntas del flujo, unifilar con nombres simples (códigos solo al pasar el mouse) y recorrido automático `?demo=1` como respaldo. Los controles extra viven en `?advanced=1`.

**Un solo texto para cada recomendación:** `shared/findingCopy.ts` reescribe en lenguaje llano el título, la frase, la explicación y los pasos de cada hallazgo (por `id`). Lo aplican la web (al cargar datos) y el servidor (`readDataset`), así que la lista, el panel de equipo y el chat llaman igual a cada recomendación. Las cifras y los hechos siguen saliendo de `findings.json`; si el pipeline cambia un hallazgo (o añade uno), hay que revisar este archivo.

**Chat sin conexión.** `server/src/agent/offline.ts` permite abrir una tienda, volver al mapa y resaltar las que encabezan el ranking. Los casos están en `server/test/sites.test.ts`.

**Grabación.** Falta grabar y cronometrar el video final en Chrome. Para capturar el edificio directamente, usa `?intro=0&cam=building`.

## 7. El mes como eje común (2026-12-02)

**Por qué.** El «día típico» de los 6 meses mezclaba dos regímenes (el aire a las 21:00 pasó de 10 kW en abril a 74 kW en setiembre; las luces nocturnas bajaron de ~30 a ~12 kW desde julio) y escondía lo principal: el consumo casi no cambió pero el recibo se duplicó porque el precio de la energía se triplicó. Elegir un mes enlaza el edificio con **su** recibo.

**Reglas.**
1. **Un solo selector de mes, en el reloj** (`Todo · abr … set`, con una mini barra del recibo de cada mes). «Todo» deja la interfaz **idéntica** a la anterior. El mes elegido se ve siempre junto al nombre de la sede («· Julio») y en la URL (`?month=2026-07`).
2. **El Resumen cuenta el mes con 3 cifras** (recibo sin IGV y cuántas veces el de abril · precio de la energía en US$/MWh y cuántas veces el de abril · pico de potencia con su fecha y hora) más **una frase por reglas**: si el consumo varió < ±12 % y el recibo subió > 25 %, dice que lo que cambió fue el precio de la energía. Sin IA y sin inventar causas: los recibos no explican *por qué* subió el precio y la interfaz lo dice.
3. **El tablero (`/bi`) es otra lente de la misma app**, no otra página: mismo selector de tres lentes en la barra superior (`Edificio 3D · Diagrama · Tablero`), mismo mes, mismo equipo. Los enlaces aparecen **donde la persona ya está mirando algo**: en el panel de un equipo «Ver su consumo mes a mes en el tablero →»; en cada tarjeta del tablero «Ver en el edificio →»; en el Resumen «Comparar mes a mes en el tablero →». Llevan el contexto por la URL (`web/src/nav.ts`) y al volver abren directamente la tienda.
4. **Color comparable entre meses:** la rampa de calor usa de referencia los perfiles de todo el periodo (un mes tranquilo no se «normaliza» para verse igual de caliente que uno cargado).
5. **El agente conoce el mes:** el contexto del chat y de la voz incluye el mes visible; puede cambiarlo (`set_month`), pedir lo que dice el recibo (`get_month_facts`) y comparar días típicos (`get_profile` con `month`).
6. **Honestidad:** lo medido explica ≈ 82 % de lo facturado (aviso en «Ver más»); el día típico de un fin de semana sale de 8–10 días por mes (más ruidoso que el de laborables).

**Verificado (2026-12-02, Chrome real con GPU, datos de muestra):** `?month=` desde la URL, cambio de mes con clic, Resumen de abril/julio/setiembre, panel de equipo («Un día típico de abril»), enlace edificio → tablero → edificio conservando mes y equipo, Analizador abierto desde `/bi?equipment=chiller-1&month=2026-07`, unifilar en setiembre a las 21:00, recorrido `?demo=1` con el paso abril/setiembre, y chat en vivo («¿Por qué subió el recibo en julio?» → responde y mueve toda la interfaz a julio). El estado de las pruebas de esta ronda está en §8.

## 8. Multisede y «modo atención» (2026-12-02, tarde)

**Por qué.** La gerencia necesita priorizar entre sedes y saber dónde actuar al llegar al 3D. Las primeras respuestas del agente sonaban técnicas.

1. **Mapa de la cadena.** Leaflet abre por defecto salvo en enlaces directos a una tienda. Cada marcador muestra la pérdida mensual evitable y un nivel con color, texto y forma. Lima se agrupa a escala nacional. «Mis tiendas» reúne tres cifras y ordena las sedes por pérdida evitable. La ficha de cada tienda muestra 2–3 problemas y un botón principal. Los mosaicos estándar de OpenStreetMap se oscurecen con CSS. CARTO es opcional con `VITE_CARTO_BASEMAP_KEY`. Los mosaicos requieren internet. Si fallan, el código muestra un aviso y mantiene la lista.
2. **Navegación con el agente.** «Muéstrame Jockey Plaza» acerca el mapa y abre el 3D (`open_site`). «¿Qué tienda pierde más?» consulta el ranking (`list_sites`). «Vuelve al mapa» vuelve al inicio y «las tres tiendas que más pierden» las resalta (`show_portfolio`). El chat comparte la vista y el identificador de tienda con el servidor.
3. **Origen de las cifras.** `shared/sites.ts` registra 11 ubicaciones de tiendas Oechsle a partir de OpenStreetMap. Centro Cívico representa a la piloto de forma referencial. En la demo pública, la piloto usa la muestra anonimizada y las otras 10 sedes llevan la etiqueta «Cifras de demostración» en el mapa. Si se abre una de esas diez, se muestra la maqueta de la piloto con el aviso permanente «Tienda de demostración».
4. **Modo atención.** El edificio se atenúa y se marcan en rojo hasta tres hallazgos con mayor ahorro directo. Cada cartel anclado al 3D reúne un número, un problema, una acción rápida (`findingQuickAction`), el ahorro anual y «Ver qué hacer →». Al pulsarlo, la cámara vuela al equipo y se abre el detalle. Al cerrarlo o pulsar Esc se vuelve a la vista general. La cabecera muestra el ahorro total (todo el ahorro directo, hoy S/ 43 900) y, debajo, cuánto suman los puntos rojos (hoy «Los 3 puntos rojos suman S/ 34 300») cuando no cubren todo, para que las tres tarjetas cuadren con el titular; el resto está en «Recomendaciones». Ofrece «Todas las recomendaciones» y «Ver todo el edificio» para explorar con el mapa de calor.
5. **Lenguaje de gerencia.** El prompt pide una frase cotidiana, una cifra en soles cuando corresponde y una acción con responsable. Máximo 60 palabras por escrito y 35 en voz. Traduce la jerga, por ejemplo «equipo de aire acondicionado» para *chiller*. `shared/findingCopy.ts` comparte los títulos y las acciones rápidas.

**Principios de IHM.** La jerarquía visual usa el rojo como señal preatentiva, acompañado de número y texto. La divulgación progresiva va de mapa a tienda, problema y detalle. La ley de Hick limita a tres los focos iniciales y la de Fitts amplía el área del botón principal. Las etiquetas junto a los equipos favorecen el reconocimiento. El indicador «Abriendo…» y el aviso de demostración hacen visible el estado. Esc cierra el detalle y «← Todas mis tiendas» vuelve al mapa. Los controles tienen foco de teclado y respetan `prefers-reduced-motion`. El contraste AA es un criterio de diseño pendiente de auditoría integral.

**Verificación de la ronda (reportada por el coordinador).** Chrome de escritorio y a 390 px cubrió mapa → tienda → atención → detalle → Esc. Claude en vivo abrió una tienda y volvió al mapa. El servidor pasó 140 pruebas, incluidas las de navegación sin modelo. También pasaron typecheck y build. El lint solo mostró avisos previos. Quedan por verificar la voz con micrófono real, Vercel de punta a punta y el mapa sin mosaicos en una sesión sin internet.

## 9. Identidad de Zeia y texto legible (2026-12-02, tarde)

Pedido: que Vatio se vea como un producto terminado que Zeia pueda usar, y que nadie tenga que acercarse a la pantalla para leer.

| Regla | Detalle |
|---|---|
| Tipografía | **Poppins** (la de zeia.com.pe) en toda la interfaz y en las láminas. No hay fuente monoespaciada: las cifras usan `tabular-nums`. |
| Tema | **Claro**, como zeia.com.pe: fondo `#F5F6F9`, tarjetas blancas, texto `#1F292E`. Marca: degradado cian → teal (`#00B7D7` → `#38E5C4`, `--gradient-zeia`) en botones principales con texto oscuro; azul `#046BD2`. El teal brillante no se lee como texto sobre blanco: el texto, las líneas y los iconos usan el teal profundo `#0B8F7C` (`--color-volt`) y los rellenos usan `--color-volt-fill`. Tokens en `web/src/index.css`. |
| Rojo | Solo para «aquí hay que actuar»: puntos del modo atención y problemas. Nunca decorativo. |
| Tamaño mínimo | Nada visible por debajo de **13 px** (cuerpo 14–15, títulos 16–20, cifras clave desde 24). Marcas de ejes de gráficos: 12 px y pocas. |
| Si no cabe, se borra | Un texto que obliga a acercarse no es relevante: se elimina en lugar de achicarlo (subtítulos, etiquetas secundarias, leyendas, números pequeños). |
| Recomendaciones | Lista: título corto + «Ahorra S/ X al año». Detalle: cifra grande, «Qué pasa» (1 frase), «Qué hacer» (1 frase con responsable) y un gráfico; supuestos y detalle técnico plegados en «Ver más detalle». |
| Agente | Respuestas de hasta 40 palabras (25 en voz), una cifra en soles y una acción con responsable. |

## 10. Explicar el recibo y hacer confiable la respuesta (2026-12-05)

**Por qué.** Una investigación de 29 productos (Tableau Pulse, Power BI, ThoughtSpot, Opower, Gridium, Willow, Matterport…) señaló que a un CEO le ayuda más (1) ver **en soles** cuánto del cambio del recibo fue precio y cuánto consumo, (2) ver **de dónde sale** lo que dice la IA y (3) pasar de «qué interesante» a «se lo encargo a Operaciones» con una forma de comprobar el ahorro.

1. **Cascada del recibo** (`shared/billBridge.ts`, una sola cuenta para todos): recibo del mes inicial → consumo → precio de la energía → pico de potencia → peajes y otros cargos → recibo del mes final, en soles sin IGV y con suma exacta. Con la muestra, abril→setiembre: S/ 75 946 → S/ 144 261 (+68 315): precio +65 549 (96 %), consumo −1 536, potencia +646, cargos +3 656. **Trampa:** el precio se calcula como importe facturado ÷ MWh, nunca `unitPrice × MWh` (en setiembre la línea de horas punta factura US$ 7 919 aunque 47,1 MWh × US$ 127,52 dan US$ 6 008).
   - `bridgeSentence` (frase completa con cifras): tablero `/bi`, chat, voz, modo local y recorrido. `bridgeHeadline` (solo la causa): **Resumen del edificio**, que pone los montos en tres filas (precio, consumo, otros) para no pasar de 3 cifras por panel (§1.2).
   - Tablero `/bi`: la cascada es el gráfico principal; el de barras y línea queda en «Mes a mes» plegable (y sigue sirviendo para elegir mes).
   - Agente: `compare_months` y `get_month_facts` devuelven `puenteRecibo`; el prompt le pide citar su frase y no inventar por qué subió el precio (el recibo no lo dice).
2. **Ver fuentes (N) y «Explícamelo más simple»** (chat). Cada consulta de datos emite `source` en `tool_start` («Recibos de luz de abril y setiembre»); bajo cada respuesta terminada se despliega la lista. Muestra QUÉ se consultó, no prueba que la respuesta sea correcta. El chip envía `EXPLAIN_SIMPLER` (`shared/chatPrompts.ts`); el servidor añade la instrucción de una analogía en ≤ 30 palabras (≤ 20 en voz) sin cifras nuevas. **Se oculta en modo local** porque sin modelo no puede reformular.
3. **«Cómo lo comprobaremos» y «Copiar orden para Operaciones»** (ficha de recomendación). `findingCheck`, `findingOwner` y `findingOrderText` en `shared/findingCopy.ts`: mensaje de texto plano (qué hacer, responsable, ahorro estimado o «potencial si se negocia», cómo comprobarlo) listo para WhatsApp o correo.
4. **Rótulo «Costo estimado de la energía medida»** (`shared/chartCopy.ts`): los gráficos en soles de los equipos medidos (≈ 82 % del recibo) no se confunden con el «Importe del recibo». También corrige los gráficos guardados antes en «Mi tablero».
5. **«Resumen en 30 s»** (`web/src/ui/briefing.tsx`, botón en la cabecera del modo atención): 4 pasos navegables (por qué subió el recibo → las dos mayores pérdidas → por dónde empezar) con Anterior · Pausar · Siguiente · Salir (también ← → espacio Esc). Los subtítulos salen de los datos y los pasos 2–3 son los mismos focos rojos del 3D. Sin voz a propósito (funciona igual sin clave de Sol ni micrófono) y deja la interfaz como estaba al salir. `?briefing=N` lo abre en el paso N, en pausa (capturas y ensayos). `?demo=1` sigue siendo el guion fijo para grabar.

**Verificado (2026-12-05, Chrome real, datos de muestra, sin IA):** recorrido completo con clics y Esc, copiar orden (portapapeles con el texto esperado), chat en modo local (respuesta con la cascada, «Ver fuentes» desplegado), tablero `/bi` con «Mes a mes», 158 pruebas del servidor, `tsc` de servidor y web, y compilación. **Sin verificar con modelo real:** el chip «Explícamelo más simple», las reglas nuevas del prompt y la emisión de `source` con el agente en vivo (solo con pruebas unitarias y clientes simulados).

**No se hizo (queda como hoja de ruta):** alertas en tiempo real, correos recurrentes, puntaje tipo ENERGY STAR, simulador de tarifas, mapa de calor por sala, avatar fotorrealista, interrupción por voz, y las opcionales «hoja imprimible de 1 página», «corte de pisos» y «Hoy / Con esta medida» sobre el 3D.

## 11. Revisión HCI y de experiencia de usuario: «un solo producto» (2026-12-05)

**Pedido.** Revisar si el proyecto sigue los principios de IHM y si se siente **un producto conectado** y no una unión de partes (mapa, edificio 3D, diagrama, tablero, chat, voz). Se revisó en Chrome con los datos reales de la tienda piloto, se aplicaron las mejoras seguras y se verificó de nuevo.

**Hallazgos y cambios** (heurísticas de Nielsen, Fitts, Hick, Miller y WCAG 2.2 AA):

| Principio | Hallazgo | Cambio |
|---|---|---|
| Consistencia (N4) | La barra superior del tablero `/bi` era otra: sin «Mis tiendas», sin «Hablar», y la tienda salía como «Tienda piloto». | Un solo selector de vista (`LensSelector`, `TopBar.tsx`) para Edificio 3D · Diagrama · Tablero, y la misma cabecera en `/bi`: «← Mis tiendas», nombre de la tienda según `shared/sites.ts`, «Hablar» y «Pregúntale a Vatio». |
| Control del usuario y libertad (N3) | Pasar de una vista a otra perdía lo que se miraba; el chat y la voz del tablero no existían. | El contexto (tienda, mes, hora, tipo de día y equipo) viaja por URL en ambos sentidos (`web/src/nav.ts`: `hrefToBuilding(ctx, { view, assistant })`, `hrefToPortfolio`). Desde el tablero, «Hablar» y «Pregúntale a Vatio» abren el 3D con la voz o el chat ya abiertos (`?voice=1`, `?chat=1`) **sin duplicar el escenario**. Al volver al mapa y reabrir la misma tienda se recupera el equipo en foco. |
| Visibilidad del estado (N1) | Con un mes elegido, el chat no lo decía. | Chip de contexto en el chat («Mostrando julio», con ✕ para limpiarlo) y «Mostrando setiembre / Todo el periodo» en el tablero. Atajo `V` anunciado en el botón. |
| Estados de error y recuperación (N9) | Los fallos mostraban texto técnico o ninguno. | Mensajes en lenguaje llano con «Reintentar» (resumen, recibos, lista de equipos, gráficos y el mapa), y el chat deja detener, reintentar la pregunta correcta y cerrar con Esc. |
| Reconocer antes que recordar (N6) | «Pregúntale a Vatio» en las tarjetas del tablero parecía un chat distinto. | Se llama «Abrir en el analizador»; el Analizador es una pestaña de primer nivel (Panorama · Analizador · Mi tablero). |
| Fitts | Botones de 32–40 px en la barra principal. | Mínimo **44 px** en «Mis tiendas», «Hablar» y «Pregúntale a Vatio»; el resto de controles ≥ 36–40 px con separación. |
| Contraste y legibilidad (WCAG AA) | Texto secundario y teal sobre blanco al borde del contraste; etiquetas de ejes en 12 px. | Tokens recalculados en `web/src/index.css`: texto secundario `#5B6B7F` (5,0:1), teal de texto `#09796A` (5,3:1), y tokens `--color-cool-text` y `--color-light-text` para texto sobre fondo claro. Etiquetas de ejes a 13 px. Foco visible global y cursor coherente en controles activos y deshabilitados. |
| Hick y Miller | Sin hallazgo: el modo atención sigue en 3 focos y los paneles en ≤ 3 cifras. | Se conservó. |
| Estética (sin cambiar funciones) | Sombras, radios y estados de botones distintos según la vista. | Tokens compartidos (`--shadow-card`, `--shadow-glass`, `--shadow-cta`, `--shadow-pill`, `--radius-control`, `--ease-out`) aplicados en HUD, chat, tablero, mapa, diagrama y voz. Los estados de selección usan el mismo teal en todas las vistas. |

### Error de datos encontrado y corregido: «Centro Cívico» no se mostraba como real

El mapa trataba **cualquier** conjunto de datos conectado como «cifras de demostración» y el agente repetía «salvo la tienda piloto, que usa datos de muestra». Con los datos reales, la ficha de la tienda decía «Cifras de demostración» aunque las cifras eran las medidas. Ahora hay tres rótulos honestos (`sourceLabel()` en `web/src/sites/model.ts`):

| Situación | Rótulo |
|---|---|
| La tienda piloto con `data/processed` | **Datos reales** |
| La tienda piloto con `data/sample` | **Datos de muestra** |
| Las otras diez tiendas | **Cifras de demostración** (siempre) |

El panel del mapa dice cuántas tiendas son reales y cuántas de demostración, y el agente lo repite sin mentir en ninguno de los dos entornos (`portfolioNote` en `server/src/agent/tools.ts`).

### ¿Son reales los datos de Centro Cívico?

Sí, con `npm run dev` (`/api/health` → `dataset: "processed"`). Se recalculó desde `data/raw`: la energía de las tres cabeceras medidas y los importes de los recibos coinciden con el CSV y con los PDF (la diferencia de ≈ 0,3 % en una estimación se explica por cómo se completan los minutos faltantes). `data/sample` es **solo** la versión anonimizada para el repositorio público y las capturas abiertas. La demo que ve el jurado se graba siempre con `processed` (el script de grabación se detiene si el servidor sirve la muestra); ver `docs/09` §1.

## 12. Que el chatbot diga lo mismo que las fuentes (2026-12-05)

Hay tres niveles de comprobación, todos reproducibles:

| Qué compara | Comando | Resultado (datos reales) |
|---|---|---|
| Las cifras de la API y de las herramientas contra **SQL independiente** sobre la base | `cd server && node --import tsx scripts/verify-figures.ts --dir ../data/processed` | 1 041 OK · 0 FALLA · 13 no verificables · 8 informativas |
| Lo que **escribe y dice el modelo real** contra las fuentes | `cd server && node --import tsx scripts/verify-chat.ts [--voz] [--solo id,id]` | 17 casos, corridos en texto y de nuevo con `--voz` (la respuesta hablada); en la última corrida con datos reales los 17 coinciden en ambos modos, 0 fallas (tras corregir tres casos, abajo). Lee SSE de `/api/chat`, extrae cifras con formatos peruanos («S/ 47 900», «127,52 US$/MWh», «unos 3 mil»), las compara por valor, unidad y redondeo, y avisa si aparece alguna cifra característica de la muestra. |
| Las respuestas con **preguntas del jurado** | `cd server && node --import tsx scripts/eval-jurado.ts` | Evaluación con el modelo real (ver `docs/09` §6) |

**Discrepancia real encontrada y corregida.** Al pedir «el ahorro anual con las recomendaciones operativas», el modelo (en texto) dio como total la suma de solo tres de las cinco recomendaciones con ahorro y (en voz) omitió la del recargo por energía reactiva; el total oficial es el de `get_summary`. Se añadió una regla al prompt (`server/src/agent/prompt.ts`): el **ahorro total anual es siempre el de `get_summary`** y, si se da un subtotal, se dice qué incluye y que no es el total. Tras el cambio, texto y voz dan el total y el rango correctos. También se pidió que el agente nunca escriba identificadores de equipos (como «tg-tr2») sino su nombre llano.

**Segunda ronda (misma fecha).** Con el modelo real salieron otras dos cosas, de naturaleza distinta:
- **Error del modelo (corregido en el prompt):** a «¿cuánto ahorro por cada kWh?» respondió con un precio calculado desde el precio de generación del recibo (dólares por MWh × tipo de cambio), que es solo una parte del costo, y no con el precio marginal que usan los gráficos en soles. Se añadió la regla «usa `get_summary` (`money.marginalPricePerKwhPEN`) o `get_month_facts`, no `get_bill`»; tres corridas seguidas dieron el precio marginal correcto.
- **Límites del verificador (corregidos en `verify-chat.ts`):** (a) «cada kWh» no se reconocía como contexto del precio por kWh; (b) en voz, redondear la diferencia exacta del recibo al sol más cercano es correcto y se rechazaba; (c) en voz, un precio dicho como «NN,NN dólares» heredaba la unidad `USD` y no `USD/MWh`, aunque la pregunta ya fijaba «por megavatio hora». No eran errores del modelo y se documentan para que nadie los «arregle» en el prompt.

Resultado final con datos reales (`data/processed`): `verify-chat.ts` 17 de 17 casos en texto y 17 de 17 con `--voz`, 0 fallas; `verify-figures.ts` 1 041 OK, 0 FALLA, 13 no verificables; 183 pruebas del servidor y typecheck en verde.

**Límites.** La verificación cubre el texto que genera el modelo; no el audio de Sol ni la repetibilidad (el modelo es en vivo y cambia de redacción: por eso la demo se regraba hasta que diga las cifras clave). Cada corrida con el modelo real gasta centavos y cuenta para el tope.
