# Entrega, video y pitch

> Plazo de entrega original: **miércoles 2 de diciembre de 2026, 4:00 p. m. (hora de Lima)**, en https://hackcis.lat/equipos/mi-equipo. La **Gran Final** es el **sábado 5 de diciembre** (Auditorio FIIS, UNI): pitch de 4 min + 2 min de preguntas. Este documento se actualizó el 2026-12-05 para la final.

## 1. Qué se entrega y dónde está cada cosa

| Pieza | Dónde | Datos |
|---|---|---|
| Repositorio (MIT) | raíz del repo, `LICENSE`, `README.md` | solo `data/sample/` (anonimizado) |
| Láminas en PDF (≤ 7 de contenido; portada y cierre aparte, hasta 9) | **para el jurado:** `entrega-real/laminas/laminas.pdf` · **versión pública:** `docs/entrega/laminas.pdf` | reales · muestra |
| Video demo **con audio** | `entrega-real/vatio-demo-con-audio.mp4` | reales |
| Video demo **sin audio** (subtítulos quemados) | `entrega-real/vatio-demo-sin-audio.mp4` | reales |
| Capturas de las láminas | `entrega-real/img/*.jpg` | reales |

**Decisión del equipo (2026-12-05): la demo que ve el jurado muestra los datos reales de Centro Cívico, no simulados.** Por eso todo lo generado con ellos va a `entrega-real/`, que está en `.gitignore`: **no se commitea ni se publica**. Se entrega al jurado por la plataforma del evento o en la sala; el repositorio público sigue limpio y reproducible con `npm run dev:sample`. La tienda piloto es la única con datos conectados; las otras diez tiendas del mapa se rotulan siempre «Cifras de demostración» (la propia demo lo dice).

La plantilla de las láminas (`docs/entrega/laminas.template.html`) **no lleva ninguna cifra**: usa `{{marcadores}}` que se rellenan con lo que responde el servidor en ejecución. Con `npm run dev` salen las reales; con `npm run dev:sample`, las de la muestra, así que cualquiera puede regenerar una versión pública.

## 2. Qué debe mostrar la demo: una plataforma agéntica, no un tablero

El riesgo era que el video pareciera «un dashboard de datos». La historia es la contraria: **un agente que decide qué consultar, calcula, verifica y habla**, con el tablero como una de sus lentes. El orden de las escenas lo cuenta así (`scripts/demo/record.mts` es la fuente de verdad del guion):

| # | Escena | Qué se ve | Qué demuestra (rúbrica) |
|---|---|---|---|
| 0 | Introducción | «Tu tienda, en energía»: plano + 4,5 millones de lecturas + recibos + agente | Problema/reto (20) |
| 1 | Mapa de la cadena | 11 tiendas ordenadas por pérdida evitable; solo la piloto con datos reales (rotulado) | Viabilidad de negocio (20), honestidad |
| 2 | Edificio 3D y modo atención | tres focos rojos con ahorro anual, «Ver qué hacer», siete recomendaciones con acción, responsable y «cómo lo comprobaremos» | Prototipo funcionando (25) |
| 3 | **Voz con Vatio** | «Hablar»: Vatio responde hablando mientras la cámara vuela al equipo, resalta y muestra gráficos como diapositivas; pregunta por el circuito («¿qué se apaga si falla el transformador 2?») | **Uso de agentes de IA (20)** |
| 4 | Tablero (`/bi`) | cascada del recibo (el precio de la energía explica casi todo el aumento) y el Analizador: se pide un gráfico en español y la IA solo llena una ficha que el servidor valida | Agentes + prototipo |
| 5 | Chat con fuentes | «¿Cuánto consumiré en octubre?»: pronóstico con prueba en meses anteriores y «Ver fuentes» | Confianza, claridad |
| 6 | Cierre | «Cada cifra, verificada»: cuántas comprobaciones, cero fallas; código abierto, listo para un piloto | Viabilidad (20) |

**Duración de la última grabación (2026-12-05, datos reales):** 4 min 46 s (introducción 19 s · mapa 25 s · edificio 33 s · voz 125 s · tablero 37 s · chat 25 s · cierre 15 s). La versión con audio copia el video de la GPU y le suma el sonido; la versión sin audio lleva los subtítulos en una banda inferior que no tapa la interfaz. Las bases piden un video de hasta 1 minuto: este es la versión completa pedida por el equipo («puede pasarse del minuto»); para un corte oficial de 60 s, grabar solo `intro,edificio,voz` con una sola pregunta o usar `?demo=1`.

Mensajes que no pueden faltar (por eso el video se pasa del minuto): (1) **agente con herramientas**, no un chat sobre un PDF; (2) **cruza fuentes** (plano + consumo + recibo); (3) **habla y mueve la cámara**; (4) **la IA no inventa**: cifras solo de herramientas y verificadas contra la base; (5) **lenguaje de gerencia**: qué pasa, cuánto cuesta, qué hacer, quién, cómo se comprueba.

## 3. Grabar la demo (con GPU) y las láminas

Todo está en `scripts/demo/` y es **reproducible**: un comando graba cada escena, otro monta los videos y otro arma las láminas.

```bash
# 1. Servidor y web con los DATOS REALES (el script se detiene si el servidor sirve la muestra)
npm run dev
# 2. Grabar (el navegador toma la pantalla completa del monitor: no toques el teclado ni el ratón)
cd server
node --import tsx ../scripts/demo/record.mts            # todas las escenas  (--scenes voz,chat para repetir solo algunas; --dry para ver el plan)
node --import tsx ../scripts/demo/assemble.mts          # → entrega-real/vatio-demo-con-audio.mp4 y vatio-demo-sin-audio.mp4
node --import tsx ../scripts/demo/build-laminas.mts     # → entrega-real/laminas/laminas.pdf (usa las capturas que dejó record.mts)
```

Requisitos: Chrome, Playwright, `gpu-screen-recorder` (VAAPI), `ffmpeg`, `pactl` (PipeWire/Pulse) y, para voz de verdad, `SOL_API_KEY` y un modelo configurado en `server/.env`.

**Cómo funciona**
- **Una escena = un archivo** (`entrega-real/escenas/NN-id.mp4` + `.cues.json` con lo que se dijo), así una toma mala se repite sin volver a grabar todo.
- **GPU:** `gpu-screen-recorder` graba el monitor a 60 fps (VAAPI) y el reloj del guion arranca cuando el archivo ya crece, para que los subtítulos queden sincronizados.
- **Escritorio aislado:** la demo corre en un workspace vacío de Hyprland (API lua `hl.dsp.focus`), con el puntero real del sistema invisible (`cursor:invisible`; el cursor que se ve es el dibujado por la demo) y un sumidero de audio virtual (`vatio_demo`): el navegador suena solo ahí, así que no se cuela música ni notificaciones. Al terminar se restaura todo (workspace, puntero y sumidero). El navegador usa un perfil propio con la traducción desactivada (si no, Chrome ofrece traducir la página).
- **Dos voces:** el narrador es Sol «Hombre joven» (`v_rxn2dp15ll2gas`), sintetizado **antes** de grabar (sin silencios) y guardado en caché por texto. Vatio habla en vivo con «Mujer adulta»; no cambies `SOL_VOICE_ID` ni `SOL_VOICE_GENDER`.
- **Micrófono simulado:** las preguntas a Vatio se inyectan en `getUserMedia` con un `AudioContext`, así que el modo voz funciona de verdad (transcripción en vivo incluida) sin micrófono físico. Es solo para la demo; ver la nota en `docs/11-voz-sol.md`.
- **Cursor visible** con ondas en cada clic (el puntero real no se mueve con Playwright).
- **Sin audio:** el montaje quema subtítulos (Poppins) con lo que dice el narrador y «Pregunta a Vatio: …», y recodifica con NVENC.
- **Cifras vivas:** el texto del narrador usa `{{marcadores}}` (recibos, ahorro de los focos, número de verificaciones…) que se rellenan con lo que dicen `/api/data` y la última verificación. Si cambian los datos, la narración cambia con ellos y nunca queda un número desfasado.

**Si algo falla**
- *La transcripción en vivo entiende mal una palabra* (p. ej. «plata» salió como «agua»): usa palabras inequívocas en las preguntas («dinero») y repite la toma.
- *Vatio responde largo:* en voz suele dar 60–190 palabras; añadir «Respóndeme en una sola frase» a la pregunta las deja en ~50–65.
- *Vatio responde distinto en cada toma* (el modelo es en vivo): repite `--scenes voz` hasta que diga las cifras clave; cada intento gasta centavos de voz y de IA (cuentan para los topes). La verificación `verify-chat.ts` comprueba esas cifras.
- *Sin saldo de voz o sin modelo:* graba con `?demo=1` (recorrido automático, ~1 min) o usa el modo escrito del escenario de voz.
- *Subtítulos desfasados:* `assemble.mts --lag=<s>` (el valor por defecto compensa la latencia del sumidero virtual).

## 4. Texto del narrador

El texto exacto está en `scripts/demo/record.mts` (una frase por escena, con los datos en `{{marcadores}}`). Resumen de lo que dice el narrador:

> **Intro.** Vatio no es un tablero más: es una plataforma agéntica de analytics. Un agente de IA cruza el plano eléctrico, seis meses de consumo y los recibos de luz, y le explica a la gerencia, sin tecnicismos, dónde se pierde la plata y qué hacer.
>
> **Mapa.** Una cadena de once tiendas ordenadas por la plata que se puede dejar de perder cada mes. Solo la piloto, Centro Cívico, tiene sus mediciones y recibos reales conectados; las demás muestran cifras de demostración, y así está rotulado.
>
> **Edificio.** Los equipos brillan según lo que gastan; tres puntos rojos suman {{focosSuma}} de ahorro directo al año y de ahí salen siete recomendaciones, cada una con qué hacer, quién lo hace y cómo comprobar el ahorro; hasta se copia la orden lista para Operaciones.
>
> **Voz.** Y se le puede hablar. *(Tres preguntas, cada una con respuesta de «una sola frase» para que la escena no se alargue:)* «Vatio, muéstrame en el edificio dónde se pierde más dinero.» (cámara y resaltado), «Vatio, muéstrame en un gráfico a qué hora se dispara la potencia.» (gráfico como diapositiva) y «Y si falla el transformador dos, ¿qué se apaga?» (razonamiento sobre el unifilar).
>
> **Tablero.** El mismo producto, como tablero: el recibo pasó de {{reciboAbril}} a {{reciboSetiembre}} y casi todo es el precio de la energía, no el consumo. Se piden gráficos en español; la IA solo llena una ficha que el servidor valida, nunca escribe código ni consultas.
>
> **Chat.** Por escrito, el agente decide qué consultar: pronostica el consumo del mes siguiente y lo comprueba contra los meses anteriores. Cada respuesta muestra las fuentes.
>
> **Cierre.** Cada cifra que dice Vatio se compara con la base de datos: {{verificaciones}}, cero fallas. Código abierto, listo para un piloto con medidores reales de Zeia.

## 5. Pitch de la Gran Final (4 min + 2 min de preguntas)

Pesos de la final: impacto en el negocio 50 %, viabilidad y prototipo 20 %, creatividad 20 %, uso de agentes 5 %, pitch 5 %. El pitch gasta casi todo el tiempo en **dinero** y **demo**, y deja claro que es una **plataforma de agentes**, no un dashboard.

| Min | Qué | Mensaje |
|---|---|---|
| 0:00–0:30 | Problema y mapa | Una gerencia multisede no sabe dónde se le va la plata ni por qué sube el recibo. Abre el mapa: 11 tiendas ordenadas por pérdida evitable; una con datos reales, diez con cifras de demostración (rotuladas). |
| 0:30–1:15 | Modo atención | Entra a la piloto: tres focos rojos, «Ver qué hacer», una acción con responsable y cómo se comprobará el ahorro. |
| 1:15–2:30 | **El agente (voz)** | «Hablar»: pregunta dónde se pierde más plata y qué pasa si falla el transformador 2. Vatio responde hablando, la cámara vuela al equipo, aparecen los gráficos. Aquí está la plataforma: herramientas, plano, consumo y recibos cruzados, sin inventar. |
| 2:30–3:15 | Por qué subió el recibo | Pasa al tablero: la cascada reparte el aumento en soles; el precio de la energía explica casi todo. Muestra el Analizador y que la IA solo llena una ficha validada. |
| 3:15–3:45 | Impacto y confianza | El ahorro anual en rango (conservador/base/optimista), sin IGV; «Ver fuentes» y las verificaciones automáticas contra la base de datos. |
| 3:45–4:00 | Viabilidad | MIT, funciona sin conexión, tope de gasto de IA; siguiente paso: medidores reales de Zeia por sede. |

Si falla internet, el agente local sigue en modo sin conexión (`/api/health` → `llm: offline`) con las mismas cifras. El recorrido automático `?demo=1` y los videos de `entrega-real/` son el plan B.

## 6. Preguntas probables del jurado (y respuestas honestas)

- **¿Cómo sé que el ahorro es real?** Cada recomendación trae fórmula reproducible, rango conservador–optimista y nivel de confianza (`calc` en `findings.json`). Los supuestos están escritos («qué tan seguros estamos») y cada una trae «cómo lo comprobaremos» con el recibo.
- **¿Qué hace el agente que un dashboard no?** Decide qué consultar, cruza fuentes que nadie cruza (recibo + plano + consumo), razona sobre el circuito («¿qué se apaga si…?»), pronostica y prueba su pronóstico en meses anteriores, simula escenarios, y responde en lenguaje de gerencia moviendo la cámara. Un dashboard no responde «¿y si…?».
- **¿Y si el modelo se equivoca o inventa?** Tres capas: (1) el agente solo habla con cifras que devuelven sus herramientas, validadas con zod; (2) `verify-figures` recalcula con SQL independiente más de mil cifras y las compara con la API y las herramientas (0 fallas); (3) `verify-chat` hace las preguntas al modelo real y comprueba que **lo que escribe y dice coincide con la fuente**. Las discrepancias que aparecieron (p. ej. un subtotal tomado por el total) se corrigieron en el prompt. En modo sin conexión no hay modelo: es determinista.
- **¿La IA del tablero escribe consultas?** No. Solo llena una ficha (`BiChartSpec`) que el servidor valida; si la IA falla, se usan reglas sin IA.
- **¿El agente lee el DWG en vivo?** No, y conviene decirlo: el plano se procesó una vez (DWG → texto estructurado → catálogo y topología, validada contra las correlaciones del CSV: p. ej. el tablero de aire = suma de sus 8 equipos, ±1 %). El agente consulta ese resultado. Para otra sede se repite esa extracción; es lo que más conviene automatizar en un piloto.
- **¿Y las empresas con varias sedes?** El mapa tiene 11 tiendas Oechsle. Solo la piloto usa datos reales conectados; las demás son cifras de demostración y así se rotulan. El siguiente paso es conectar cada sede a sus medidores reales de Zeia.
- **¿Por qué subió la tarifa?** Los recibos no lo dicen: muestran que el precio de la energía se triplicó con el consumo casi igual. Vatio lo señala (confianza baja) y recomienda preguntarlo a la comercializadora; no inventa una causa.
- **¿Por qué solo explica el 82 % del recibo?** Los medidores instalados cubren ≈ 82 % de lo facturado. Lo mostramos y lo convertimos en una recomendación (ampliar la medición).
- **Las cifras anuales parten de abril–setiembre.** Es cierto (otoño–invierno en Lima); puede subestimar el verano. Está declarado.
- **¿Cuánto cuesta operarlo?** Medido en la evaluación del 2026-12-05 con Claude Haiku 5.5 (Bedrock): ≈ **US$ 0,0016 por respuesta del agente** (consultas a herramientas incluidas; unos US$ 0,10 gastados en ~70 respuestas, ver `GET /api/gasto`). Supuesto de dimensionamiento: 11 sedes × 200 conversaciones al mes × 3 respuestas ≈ **US$ 10 al mes** de IA, frente a pérdidas evitables de decenas de miles de soles por sede. La voz (Sol) tiene su propio tope (`VATIO_VOZ_LIMITE_*`). Es un cálculo propio con esos supuestos, no una tarifa contratada; el tope `VATIO_LIMITE_USD` corta el gasto, aunque en serverless solo por instancia.
- **¿Qué pasa si alguien abusa del chat?** Hay un cuerpo máximo de 256 KB (413), 40 preguntas por minuto y cliente (429) y un tope de gasto; son defensas por instancia, no un límite global en Vercel. Para producción haría falta un almacén compartido (KV/Redis) y autenticación.
- **¿Qué falta para producción?** Datos en línea (no archivos), temperatura para validar confort, y permisos para actuar sobre los equipos (hoy solo recomienda).
- **¿Los datos reales están en el repo?** No. `data/raw`, `data/processed` y `entrega-real/` están ignorados por git; `data/sample` es una versión anonimizada.

## 7. Lista de verificación final

- [ ] `npm run typecheck` y `npm test` pasan; `verify-figures.ts` con 0 FALLA; `verify-chat.ts` sin discrepancias.
- [ ] Mirar `entrega-real/vatio-demo-con-audio.mp4` entera (voz clara, sin música ajena, la cámara y los gráficos coinciden con lo que dice Vatio) y la versión sin audio (subtítulos legibles).
- [ ] Abrir `entrega-real/laminas/laminas.pdf`: 9 páginas como máximo, ≤ 7 de contenido, sin letra pequeña.
- [ ] `git status` no muestra nada de `data/raw/`, `data/processed/` ni `entrega-real/`.
- [ ] Video y PDF subidos, repositorio enlazado en https://hackcis.lat/equipos/mi-equipo (si el evento aún lo permite).
- [ ] (Final del sábado) Ensayar el pitch con cronómetro; probar el proyector a 1920×1080 y el plan B (`?demo=1`, videos).
