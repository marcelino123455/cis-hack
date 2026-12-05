# Modo conversación por voz (Sol) — 2026-12-02

> **Qué es:** la persona habla con Vatio. Vatio **escucha**, piensa con los datos de la tienda, **responde hablando** y, mientras habla, **mueve la cámara 3D** hasta el equipo del que habla, resalta lo importante y muestra una **tarjeta con 1–3 cifras**. Una mascota (Vatio, una chispa lima con un rayito) reacciona: escucha, piensa, habla con la boca sincronizada con la voz.
> **Para quién:** la gerencia/CEO sin conocimientos técnicos. Meta de diseño: cero fricción y nada abrumador (una sola cosa nueva en pantalla cada vez).
> **Proveedor de voz:** [Sol](https://www.buildsol.ai/docs) (texto a voz + transcripción en vivo, voces de Latinoamérica). El modelo que razona sigue siendo Claude (Bedrock/Anthropic); Sol solo pone la voz y los oídos.

## 1. Cómo se usa
- Botón **Hablar** (barra superior) o tecla **V**. Salir: ✕ del escenario, **Esc** dentro del escenario o **V** otra vez.
- Primera vez: Vatio saluda y se queda escuchando. Se habla normal; al callar ~1 s, Vatio entiende y responde. Después de responder **vuelve a escuchar solo** (conversación continua). Si nadie habla en ~11 s se pone en reposo (deja de gastar); se reanuda tocando a la mascota o el micrófono.
- Interrumpir: tocar a la mascota corta lo que dice y vuelve a escuchar. (No hay interrupción *por voz* mientras habla: el micrófono no se envía mientras Vatio habla, para que no se escuche a sí mismo.)
- Sin micrófono, sin permiso o sin voz disponible: el escenario ofrece **escribir** y sigue con subtítulos y la misma coreografía en pantalla.
- Ajustes (icono de controles): nombre (opcional, Vatio lo usa una vez al empezar) y voz (Mujer joven / Mujer adulta / Hombre joven, todas de Perú). Se guardan en `localStorage` (`vatio-voz`).

## 2. Contrato de Sol que usamos (verificado con la cuenta real, 2026-12-02)
Doc oficial: <https://www.buildsol.ai/docs> · guía para agentes: <https://www.buildsol.ai/sol-api.md> · SDK: <https://github.com/hectordiazgomez/sol-sdks> (paquete npm `buildsol` 0.1.1, MIT, Node ≥ 20). Auth REST: `Authorization: Bearer <SOL_API_KEY>`; la clave **solo** vive en `server/.env`.

| Uso | Endpoint | Lo que observamos |
|---|---|---|
| Texto a voz | `POST /v1/text-to-speech` `{text, voice_id, speed, output_format:'pcm'}` | Respuesta **binaria** `audio/pcm` en streaming, PCM16 little-endian mono, **24 000 Hz** (`X-Sample-Rate`). ~0,8–1,3 s hasta el primer byte; sintetiza más rápido que tiempo real. Máx. 3 000 caracteres (nosotros 600 por frase). Cabeceras: `X-Request-Id`, `X-Characters`, `X-Voice-Id`, `X-Model-Version`, `X-Sol-Text-Normalization: nemo-es-v4`. |
| Voces | `GET /v1/voices?country=PE` | 3 presets de Perú: Mujer joven, Mujer adulta, Hombre joven. El servidor elige del catálogo real (nunca IDs escritos a mano) y valida la voz que pide el navegador. |
| Saldo de voz | `GET /v1/balance` | `characters_remaining` (1 010 000 al conectar). Es el saldo de **voz**; la transcripción usa un saldo USD aparte. |
| Sesión de escucha | `POST /v1/audio/transcription-sessions` `{model:'sol-transcribe-v1', language:'es'}` | `{url:'wss://api.buildsol.ai/v1/audio/transcriptions/live', token (un solo uso, 60 s), max_seconds:300, audio_format: pcm_s16le 16 kHz mono, billing: USD 0,54/hora}`. |
| Transcripción en vivo | WebSocket de esa `url` | `{type:'start', token}` → `ready` (~1 s) → audio PCM16 16 kHz mono (bloques de 100 ms = 3 200 bytes, a tiempo real) → eventos `transcript {text, final}` → `{type:'stop'}`. |

**Hallazgos que cambian cómo lo usamos**
- El texto final llega como `transcript` con `final:true` **~0,4 s tras `stop`**; el evento `completed` (solo facturación) tarda **~3 s más**. La guía dice «espera `completed`»: nosotros tomamos el `final:true` y cerramos el socket (ahorra 3 s por turno). Si no llega `final`, se usa la última hipótesis a los 3,5 s.
- Las hipótesis `transcript` llegan a veces desordenadas (una más corta después de una más larga): no se retrocede a un prefijo más corto mientras no sea `final`.
- Sol normaliza el texto en español (`nemo-es-v4`): lee bien «S/ 18 450», «77,5», «18:00», «12 %». Falla con siglas entre paréntesis («(HP)» → «HP») y sufijos («1,3 M» → «1,3 ms»): de eso se ocupa `shared/speech.ts` (`toSpeech`).
- Reconoce «Vatio» como «Batio»/«Matt»: el prompt de voz lo avisa al modelo.
- No se reintentan las locuciones (`maxRetries: 0`): una locución interrumpida puede cobrarse; ante error se pasa a subtítulos.

## 3. Arquitectura
```
 micrófono ─► AudioWorklet (PCM16 16 kHz) ─► WebSocket Sol (token del servidor) ─► texto
                                                                                     │
   ┌──────────────────────────── POST /api/chat {voice:true,userName} (SSE) ◄────────┘
   ▼
 agente (Claude + herramientas) ─► text · ui(acciones) · tool_* · suggestions
   ▼
 Conductor: texto → frases (shared/speech.ts) → POST /api/voice/speak (PCM streaming) → WebAudio
            acciones de pantalla en la MISMA línea de tiempo: se ejecutan al terminar la frase anterior
   ▼
 Escenario: mascota (boca = nivel de audio de salida) · subtítulo = frase que suena · tarjeta de cifras
```
| Pieza | Archivo |
|---|---|
| Cliente de Sol (SDK oficial), errores en lenguaje llano | `server/src/voice/sol.ts` |
| Rutas `/api/voice/status · /speak · /transcription-session`, origen, validación | `server/src/voice/routes.ts` |
| Límites por cliente + tope global persistido (`server/.voz.json`) | `server/src/voice/limits.ts` |
| Prompt de voz, herramientas nuevas | `server/src/agent/prompt.ts` (`voicePrompt`), `server/src/agent/tools.ts` |
| Contrato compartido | `shared/voice.ts`, `shared/types.ts` (acciones `zone`, `overview`, `play`, `card`), `shared/speech.ts` |
| Reproducción PCM, muletillas | `web/src/voice/speaker.ts`, `web/src/voice/engine.ts` |
| Director de la coreografía (voz + cámara + cifras) | `web/src/voice/conductor.ts` |
| Micrófono + transcripción + detección de silencio | `web/src/voice/listener.ts`, `web/public/vatio-capture.worklet.js` |
| Estado y ciclo de conversación | `web/src/voice/voiceStore.ts`, `web/src/voice/engine.ts` |
| Mascota y escenario | `web/src/voice/Mascot.tsx`, `VoiceStage.tsx`, `VoiceButton.tsx`, `voice.css` |
| Acciones de pantalla compartidas (chat y voz) | `web/src/ui/uiActions.ts`, `web/src/ui/chat/session.ts` |

**Coreografía.** El agente emite en orden «frase → acción → frase → acción». La regla de oro del prompt: *lo primero es una frase hablada corta, antes de cualquier herramienta*. Cada acción (`focus_equipment`, `go_to_zone`, `show_figures`…) se programa para el instante en que termina la frase anterior, así la cámara vuela mientras suena la siguiente. Si el modelo tarda en arrancar, suena una **muletilla** pregrabada («A ver.», «Veamos.») a los 1,3 s. Voz silenciada o con fallo: mismos subtítulos y acciones con un ritmo de ≈ 2,7 palabras/s.

**Herramientas nuevas del agente** (todas validadas con zod; la IA no escribe código): `go_to_zone` (edificio, azotea, patio, cuarto de tableros, pisos), `show_overview`, `set_view` (3D/unifilar), `play_clock` (deja correr el día), `show_figures` (solo en modo voz: tarjeta con 1–3 cifras ya formateadas).

## 4. Configuración y pruebas
`server/.env` (ver `server/.env.example`): `SOL_API_KEY` (obligatoria para hablar; crearla en <https://www.buildsol.ai/api-keys>), `SOL_VOICE_ID`/`SOL_VOICE_GENDER`/`SOL_VOICE_COUNTRY`/`SOL_SPEED`/`SOL_INSTRUCTION` (opcionales), `VATIO_VOZ=0` (apagar), `VATIO_VOZ_LIMITE_CARACTERES` (400 000), `VATIO_VOZ_LIMITE_SESIONES` (800), `VATIO_TRUST_PROXY=1` (detrás de proxy). Sin clave la app funciona igual, solo escrita.
- Estado: `GET /api/voice/status` · uso: `GET /api/gasto` (campo `voz`). Reiniciar los topes: borrar `server/.voz.json`.
- Tests sin red (SDK con `fetch` simulado): `npm test` (suite `voice-*`, `agent-voice`, `speech`).
- Prueba real corta contra Sol (gasta centavos): `cd server && node --import tsx scripts/sol-prueba.ts`.
- Para probar la web sin micrófono: botón **Hablar** → el micrófono falla con gracia y queda la escritura.

## 5. Qué está verificado (y con qué)
| Qué | Cómo | Resultado (2026-12-02) |
|---|---|---|
| Servicio de Sol, rutas, límites, topes, errores traducidos, cancelación de la locución | **Simulado**: `npm test` con `fetch` falso (sin red, sin clave) | 112 pruebas pasan |
| Texto a voz, catálogo de voces, saldo, sesión de transcripción, rechazo de `Origin` ajeno | **Real** contra Sol (cuenta del equipo) | Funciona; primer sonido ≈ 1,1 s |
| Ida y vuelta voz → texto («Quiero saber cuánto consume el chiller.») | **Real**: `scripts/sol-prueba.ts` | Entendió la frase exacta; texto final 0,2–0,4 s tras `stop` |
| Agente en modo voz con el modelo real (Haiku 4.5): frase inicial, herramientas en paralelo, tarjeta, ≈ 65 palabras | **Real** | Primera frase a ~1–2,4 s |
| Flujo completo en Chrome: saludo → escucha → pregunta → cámara → tarjeta → sugerencias → vuelve a escuchar; pregunta escrita y sugerencias tocadas; 1568×728 con paneles abiertos | **Real**, con un **micrófono simulado** (audio de Sol inyectado en `getUserMedia`) | Sin errores en consola |
| Micrófono físico, otros navegadores, altavoces/eco reales | No verificado | Pendiente (ver límites) |

## 6. Seguridad y costos
- La clave de Sol no sale del servidor (ni bundle, ni logs, ni `NEXT_PUBLIC_*`). El navegador solo recibe un token de un solo uso de 60 s para la transcripción.
- `/api/voice/*` no es un proxy abierto: rechaza `Origin` ajenos (403), limita por cliente (90 frases/min, 9 000 caracteres/min, 40 sesiones/10 min) y tiene un tope global persistente (caracteres y sesiones). Al llegar al tope Vatio deja de hablar pero el texto sigue.
- Costo orientativo: voz ≈ un carácter por carácter leído (una respuesta típica ≈ 400–600 caracteres → ~2 000 respuestas con 1 M de caracteres); escucha USD 0,54/hora de audio enviado (solo mientras se espera una frase).

### Gráficos y cámara en voz (2026-12-05)
- Cuando la pregunta trata de un piso, zona o equipo, el agente mueve la cámara (`go_to_zone`, `focus_equipment`, `highlight_equipment`) en la misma tanda de herramientas que consulta datos, y si muestra un gráfico de esos equipos lo hace con `show_chart`. El gráfico llega al front como acción `chart`; en voz el motor (`engine.ts`) lo guarda en `useVoice.charts` y `ChartSlides` lo dibuja como diapositiva a la derecha, a su turno dentro de la línea de tiempo del conductor (se explica hablando, de a uno).
- La etiqueta `<grafico id="…"/>` es del chat escrito: el conductor la quita de la voz y de los subtítulos.
- Si la voz falla a mitad de respuesta no se muestra error: sigue en subtítulos y el siguiente turno reintenta con voz.
- Prueba sin micrófono: con el micrófono bloqueado o apagado, el modo voz admite «Escribir pregunta» y usa el mismo flujo (agente → cámara → diapositivas → voz).

### Grabar la demo con la voz (2026-12-05)
- `scripts/demo/` usa el mismo **micrófono simulado** de arriba para hacer las preguntas a Vatio: el narrador (Sol «Hombre joven») se sintetiza antes de grabar y su audio se inyecta en `getUserMedia` de la página; Vatio responde en vivo con «Mujer adulta». Así se graba la voz de verdad (transcripción en vivo incluida) sin micrófono físico ni ruido de la sala. El script espera las fases del escenario (`data-phase="listening" | "speaking"`) en vez de usar pausas fijas.
- Al grabar, el navegador de la demo suena solo en un sumidero de audio virtual, así que no se cuela nada ajeno. Detalle en `docs/09` §3.
- Preguntas ensayadas con el modelo real que funcionan bien para el video (todas con «Respóndeme en una sola frase», que baja la respuesta de 90–190 a ~50–65 palabras): «Vatio, muéstrame en el edificio dónde se pierde más dinero» (cámara a la azotea y resaltado de los equipos), «Vatio, muéstrame en un gráfico a qué hora se dispara la potencia» (`show_chart` como diapositiva) y «Y si falla el transformador dos, ¿qué se apaga?» (`inspect_circuit`: resalta los equipos que cuelgan de él). Ojo: la transcripción confundió «plata» con «agua»; mejor «dinero».
- Por respuesta el agente puede dar hasta 14 rondas de herramientas (`MAX_AGENT_TURNS`), así que las respuestas largas con varios gráficos tardan; el video espera a `listening`.

## 7. Limitaciones conocidas
- Sin interrupción por voz mientras Vatio habla (solo tocando a la mascota o escribiendo).
- La latencia total (fin de frase → primera palabra) es ≈ 3 s: ~1 s de cierre por silencio + ~2,4 s del modelo hasta su primera frase (cubierta por una muletilla) + ~0,8 s de síntesis.
- La tarjeta de cifras aparece cuando termina la frase que el agente escribió antes de pedirla; el prompt le pide pedirla *antes* de decir «te dejo las cifras», pero a veces llega al final de esa frase.
- Probado en Chrome. Safari/Firefox deberían funcionar (AudioWorklet y WebAudio estándar) pero no se verificaron.
- La transcripción puede equivocarse con ruido o con nombres propios; el prompt le pide al modelo pedir que repitan si no entiende.
- El tope y el límite por cliente viven en memoria/archivo del proceso: con varias instancias del servidor serían por instancia.
