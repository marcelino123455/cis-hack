# Entrega, video y pitch

> Plazo de entrega: **miércoles 2 de diciembre de 2026, 4:00 p. m. (hora de Lima)**, en https://hackcis.lat/equipos/mi-equipo. Solo cuentan los commits hechos dentro de la ventana (del sábado 28 de noviembre 00:00 al miércoles 2 de diciembre 16:00).

## 1. Qué se entrega y dónde está cada cosa

| Pieza | Estado | Dónde |
|---|---|---|
| Repositorio (MIT) | Código completo; falta hacer los commits | raíz del repo, `LICENSE`, `README.md` |
| Láminas en PDF (≤ 7 de contenido) | Listo. 8 páginas 16:9 (portada + 7 de contenido) | `docs/entrega/laminas.pdf` (fuente editable: `docs/entrega/laminas.html`) |
| Video demo (≤ 1 min) | Pendiente de grabar. Guion con conversación por voz con Vatio (tienda piloto Centro Cívico); respaldo con chat escrito y recorrido automático | ver §2 y §3 |

**El despliegue de Vercel para los jurados usa los datos reales** (`data/processed`, decisión del 2026-12-02; debe ser privado). Las láminas y el video públicos usan el dataset **anonimizado** (`data/sample`): `AGENTS.md` prohíbe mostrar capturas de los datos reales del reto. Si Zeia autoriza mostrar las cifras reales, basta ejecutar `npm run dev` (usa `data/processed`) y repetir las capturas con `scripts/shot.sh`.

**Láminas (2026-12-02).** La portada muestra el modo atención. La lámina 4, «De la cadena a la tienda», muestra el mapa con las cifras de demostración identificadas. La 5 compara meses y la 6 muestra una respuesta del agente sobre la muestra anonimizada.

## 2. Grabar el video de 1 minuto

```bash
npm install
npm run dev:sample                         # servidor + web con los datos anonimizados
# opcional, para que el agente use Claude en vivo (si no, responde en modo sin conexión, con las mismas cifras):
#   copia server/.env.example a server/.env y completa el proveedor antes de npm run dev:sample:
#   Bedrock (el del equipo): VATIO_PROVIDER=bedrock + AWS_BEARER_TOKEN_BEDROCK; o API directa: ANTHROPIC_API_KEY
# para la voz (el centro de este video) hace falta además SOL_API_KEY en server/.env; sin ella el modo voz queda en escritura con subtítulos
```

**El video se centra en la conversación por voz con Vatio**, que pesa más que el chat escrito (`docs/11-voz-sol.md`). La tienda es **Centro Cívico**: la piloto y la única con datos de muestra derivados de mediciones reales y anonimizados. Con ella no aparece el aviso «Tienda de demostración» ni hace falta explicarlo en pantalla. Grábalo siempre con `npm run dev:sample`.

### Tres voces, sin mezclarlas

| Voz | Quién | Cómo se genera |
|---|---|---|
| **Narrador** | Sol, «Hombre joven» (Perú), `voice_id` `v_rxn2dp15ll2gas` | Aparte de la interfaz: `POST /api/voice/speak` con `{ text, voiceId: "v_rxn2dp15ll2gas" }` (PCM 24 kHz mono) y se monta al editar. |
| **Vatio** (el asistente) | Sol, «Mujer adulta» (la voz de siempre de la app) | En vivo, dentro de la app. **No cambies** `SOL_VOICE_ID` ni `SOL_VOICE_GENDER`. Antes de grabar comprueba en los ajustes del escenario que esté marcada «Mujer adulta»: si el navegador guardó otra voz (`vatio-voz` en `localStorage`), esa manda sobre la del servidor. |
| **La persona que pregunta** | Tu voz (un wav corto, recomendado) o, si no, Sol «Mujer joven» | Micrófono simulado, como en la prueba de `docs/11`. Evita usar la voz del narrador o la de Vatio para que se distingan las tres. |

### Cómo se graba

Se graba **por turnos** (saludo, pregunta 1, pregunta 2, cierre) y se monta con `ffmpeg`. Así se recortan las esperas del agente sin perder la sincronía. Las respuestas de Vatio son en vivo y cambian de redacción: repite la toma hasta que diga las cifras de la columna «Debe decir». Cada intento gasta unos centavos de voz y de Claude (cuenta para los topes). El video final dura **≤ 60 s**; el guion suma unos 56 s.

| Tiempo | Pantalla | Audio |
|---|---|---|
| 0–8 s | Mapa de las 11 tiendas con la etiqueta «Cifras de demostración» y el marcador de Centro Cívico (la piloto). | **Narrador** (§3). |
| 8–13 s | Pulsa «Hablar» (tecla `V`): se abre el escenario y la mascota saluda. | **Vatio** saluda con su texto fijo: «Hola. Soy Vatio. Pregúntame lo que quieras de tu tienda y te la voy mostrando.» |
| 13–17 s | Los subtítulos en vivo muestran lo que dice la persona. | **Persona:** «Vatio, ábreme Centro Cívico. ¿Dónde estoy perdiendo más plata?» |
| 17–29 s | El mapa se acerca, se abre el edificio, la cámara vuela al equipo y aparece una tarjeta con 1–3 cifras. | **Vatio** (≤ 25 palabras). Debe decir: unos S/ 17 900 al año por bajar unos 25 kW a las 18:30–19:30, y una acción con responsable (mantenimiento). |
| 29–33 s | Sigue en el edificio. | **Persona:** «¿Y por qué me subió tanto el recibo en julio?» |
| 33–44 s | El selector de mes pasa a julio y la tarjeta muestra consumo casi igual y precio de la energía casi triple. | **Vatio** (≤ 25 palabras). Debe decir: casi no consumió más, la energía cuesta casi el triple desde julio, y que lo consulte con su comercializadora (no inventa una causa). |
| 44–56 s | Pulsa Esc para volver a la vista general: siete recomendaciones y el ahorro anual. Cierra con una tarjeta final (nombre del producto y repositorio). | **Narrador** (§3). |

**Respaldo.** Si falla el micrófono o la voz, el escenario permite escribir: usa el chat escrito con «Muéstrame Centro Cívico» y los mismos pasos de pantalla. El recorrido automático `?demo=1` dura 54 s desde el inicio, enfoca Jockey Plaza (tienda de demostración), abre automáticamente la piloto, muestra el modo atención y un detalle, compara abril con setiembre y luego pregunta al agente por el horario del aire. `&captions=0` oculta sus subtítulos.

## 3. Texto del narrador y guion de la conversación (≈ 56 s)

**Narrador** (voz «Hombre joven», `v_rxn2dp15ll2gas`; solo habla en dos momentos, para no pisar a Vatio):

> **0–8 s** Once tiendas Oechsle: diez con cifras de demostración y la piloto, Centro Cívico, con datos de muestra anonimizados. Hablemos con Vatio.
>
> **44–56 s** Siete recomendaciones y casi cuarenta y cuatro mil soles de ahorro anual en la piloto. Todo explicado hablando, sin tecnicismos.

**Conversación** (la persona pregunta con su voz; Vatio responde con la voz «Mujer adulta»). Las respuestas de Vatio son orientativas: las genera el agente en vivo, con un máximo de 25 palabras (regla del modo voz en `server/src/agent/prompt.ts`) y solo con cifras que devuelven sus herramientas.

> **13–17 s · Persona:** «Vatio, ábreme Centro Cívico. ¿Dónde estoy perdiendo más plata?»
>
> **17–29 s · Vatio:** «Abro Centro Cívico. A las siete de la noche se encienden demasiados equipos juntos: unos dieciocho mil soles al año. Pide a mantenimiento escalonarlos.»
>
> **29–33 s · Persona:** «¿Y por qué me subió tanto el recibo en julio?»
>
> **33–44 s · Vatio:** «Casi no consumiste más, pero desde julio la energía cuesta casi el triple. Pregunta a tu comercializadora el motivo.»

Cifras de la muestra piloto que respaldan lo anterior (`data/sample`): hallazgo `peak-demand` (bajar 25 kW entre 18:30 y 19:30, ahorro base S/ 17 900 al año, rango S/ 10 700–36 000); hallazgo `energy-price-spike` (precio marginal de S/ 0,19 a S/ 0,51 por kWh, confianza baja, sin causa asegurada); suma de los siete hallazgos: S/ 43 900 al año (rango S/ 27 900–78 100), sin contar la negociación del precio.

## 4. Pitch de la Gran Final (4 min + 2 min de preguntas)

Pesos de la final: impacto en el negocio 50 %, viabilidad y prototipo 20 %, creatividad 20 %, uso de agentes 5 %, pitch 5 %. Por eso el pitch gasta casi todo el tiempo en **dinero** y **demo**.

| Min | Qué | Mensaje |
|---|---|---|
| 0:00–0:30 | Mapa y problema | Abre el mapa con las 11 tiendas. Explica cómo una gerencia prioriza sedes por pérdida evitable y señala que 10 usan cifras de demostración. |
| 0:30–1:00 | Agente | Escribe «Muéstrame Jockey Plaza». El mapa se acerca y abre el 3D. Señala el aviso de que usa la maqueta piloto. |
| 1:00–2:45 | Modo atención y detalle | Muestra los tres focos rojos y pulsa «Ver qué hacer». Explica cómo Vatio cruza plano, consumo y recibos para mostrar una acción y su ahorro. Pulsa Esc y vuelve al mapa. Si hay tiempo, muestra la piloto y compara abril con setiembre. |
| 2:45–3:30 | Impacto | La muestra piloto estima cerca de S/ 44 000 al año en ahorro directo. Abre el detalle para mostrar el rango y la fórmula. |
| 3:30–4:00 | Viabilidad | Prototipo de código abierto. El siguiente paso es conectar cada sede a sus medidores reales de Zeia. |

Si falla internet, el agente local puede seguir en modo sin conexión (`/api/health` → `llm: offline`). El código del mapa prevé un aviso y conserva la lista cuando faltan los mosaicos. El recorrido automático `?demo=1` queda como respaldo.

## 5. Preguntas probables del jurado (y respuestas honestas)

- **¿Cómo sé que el ahorro es real?** Cada hallazgo trae fórmula reproducible, rango conservador–optimista y nivel de confianza (`calc` en `findings.json`). Los supuestos están escritos en el hallazgo («qué tan seguros estamos»).
- **¿Qué hace el agente que un dashboard no?** Decide qué consultar, cruza fuentes que nadie cruza (recibo + plano + consumo), simula escenarios y responde en lenguaje de gerencia moviendo la cámara. Un dashboard no responde «¿y si…?».
- **¿El agente lee el DWG en vivo?** No, y conviene decirlo tal cual: el plano se procesó una vez (DWG → texto estructurado → catálogo y topología, con la jerarquía validada contra las correlaciones del CSV: p. ej. el tablero de aire = suma de sus 8 equipos, ±1 %). El agente consulta ese resultado con herramientas. Para otra sede se repite ese paso de extracción; es la parte que más conviene automatizar en un piloto.
- **¿Y las empresas con varias sedes?** Hay un mapa con 11 tiendas Oechsle en ubicaciones reales. Centro Cívico representa a la piloto, cuya sede real es confidencial. Solo la piloto usa datos de muestra derivados de mediciones reales y anonimizados. Las demás tiendas muestran cifras de demostración. El siguiente paso es conectar cada sede a sus medidores reales de Zeia.
- **¿Por qué subió la tarifa en julio?** Los recibos no lo dicen: muestran que el precio de la energía pasó de 39 a 104–128 US$/MWh con el consumo casi igual. Vatio lo señala (hallazgo de negociación, confianza baja) y recomienda preguntarlo a la comercializadora; no inventa una causa.
- **¿Y si el modelo se equivoca o inventa?** El agente solo habla con cifras que devuelven sus herramientas, y el prompt le exige admitir límites. En modo sin conexión no hay modelo: es determinista.
- **¿Por qué solo explica el 82 % del recibo?** Los medidores instalados cubren ≈ 82 % de lo facturado. Lo mostramos en la interfaz y lo convertimos en un hallazgo (ampliar la medición).
- **Las cifras anuales parten de abril–setiembre.** Es cierto (otoño–invierno en Lima); puede subestimar el verano. Está declarado en el resumen y en los supuestos.
- **¿Cómo escala a varias sedes?** El piloto con Zeia requiere repetir el procesamiento por sede y asociar a cada tienda su catálogo, sus recibos, sus perfiles de consumo y sus recomendaciones.
- **¿Qué falta para producción?** Datos en línea (no archivos), temperatura para validar confort, y permisos para actuar sobre los equipos (hoy solo recomienda).
- **¿Los datos reales están en el repo?** No. `data/raw` y `data/processed` están ignorados por git; `data/sample` es una versión anonimizada.

## 6. Lista de verificación final (antes del miércoles 16:00)

- [ ] `npm run typecheck` y `npm test` pasan.
- [ ] `grep -rIlE "<identificadores del cliente>" . --exclude-dir=node_modules --exclude-dir=raw --exclude-dir=processed` no encuentra nada (hay un test que lo verifica sobre `data/sample`).
- [ ] Commits dentro de la ventana, con licencia MIT y el nombre del equipo en `LICENSE`.
- [ ] Video ≤ 1 min subido, PDF de 8 páginas subido (portada + 7 de contenido), repositorio enlazado en https://hackcis.lat/equipos/mi-equipo.
- [ ] (Final del sábado) Ensayar el pitch con cronómetro; probar el proyector a 1920×1080 y el plan B.
