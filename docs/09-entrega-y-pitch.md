# Entrega, video y pitch

> Plazo de entrega: **miércoles 2 de diciembre de 2026, 4:00 p. m. (hora de Lima)**, en https://hackcis.lat/equipos/mi-equipo. Solo cuentan los commits hechos dentro de la ventana (del sábado 28 de noviembre 00:00 al miércoles 2 de diciembre 16:00).

## 1. Qué se entrega y dónde está cada cosa

| Pieza | Estado | Dónde |
|---|---|---|
| Repositorio (MIT) | Código completo; falta hacer los commits | raíz del repo, `LICENSE`, `README.md` |
| Láminas en PDF (≤ 7) | Listo: 7 láminas 16:9 | `docs/entrega/laminas.pdf` (fuente editable: `docs/entrega/laminas.html`) |
| Video demo (≤ 1 min) | Hay que grabarlo: el modo demo lo hace automático | ver §2 |

Las láminas y el video usan el dataset **anonimizado** (`data/sample`): `AGENTS.md` prohíbe mostrar capturas de los datos reales del reto. Si Zeia autoriza mostrar las cifras reales, basta ejecutar `npm run dev` (usa `data/processed`) y repetir las capturas con `scripts/shot.sh`.

## 2. Grabar el video de 1 minuto

```bash
npm install
npm run dev:sample                         # servidor + web con los datos anonimizados
# opcional, para que el agente use Claude en vivo (si no, responde en modo sin conexión, con las mismas cifras):
#   copia server/.env.example a server/.env y completa el proveedor antes de npm run dev:sample:
#   Bedrock (el del equipo): VATIO_PROVIDER=bedrock + AWS_BEARER_TOKEN_BEDROCK; o API directa: ANTHROPIC_API_KEY
```

1. Abre `http://localhost:5173/?demo=1` en Chrome a pantalla completa (1920×1080, F11).
2. Empieza a grabar (OBS, `wf-recorder`, o la grabadora del sistema) y recarga la página: el recorrido arranca solo.
3. Dura ≈ 3 s de intro + 55 s. Recorta el inicio y el final; el total queda por debajo de 60 s.
4. `?demo=1&captions=0` quita los subtítulos si vas a narrar encima. El texto del locutor está en §3.

Qué hace el recorrido (todo con las mismas acciones que haría una persona; sigue el flujo MVP de `docs/10-simplificacion-y-flujo-mvp.md`; las cifras de los subtítulos salen del dataset):

| Segundo | Pasa | Subtítulo |
|---|---|---|
| 0 | El reloj recorre la mañana: las luces prenden, los chillers arrancan | Esta tienda gasta S/ 107 646 al mes en luz. Vatio te explica por qué. |
| 5,5 | Cámara a la azotea, 13:00 | Cada equipo brilla según lo que consume. El aire acondicionado se lleva el 49 %. |
| 9,5 | Clic en el Chiller 1: panel simple con kW ahora, día típico y su recomendación | Un clic en un equipo y Vatio lo explica en lenguaje simple. |
| 14,5 | **Abril** elegido en el reloj, 21:00: el edificio, el Resumen y el recibo cambian juntos | Abril: recibo de S/ 75 946 y el aire casi apagado a las 9 de la noche (10 kW). |
| 19 | **Setiembre** en el mismo reloj: el aire sigue encendido y el recibo casi se duplicó | Setiembre: el recibo es 1,9 veces mayor. El consumo casi no cambió; la energía costó 3,3 veces más por MWh. |
| 25 | Vuelve a «Todo»; pestaña «Recomendaciones»: lista ordenada por ahorro | Las recomendaciones, ordenadas por cuánta plata ahorran. |
| 28,5 | Recomendación #1 con equipos resaltados y gráfico hoy vs. propuesto | Cada una dice qué pasa, cuánto ahorra y qué hacer. |
| 36,5 | Pregunta al agente: «¿Y si arranco los chillers 1 hora más tarde?» | Pregúntale al agente: calcula con los datos reales y te responde en soles. |
| 45,5 | Diagrama unifilar animado | Y este es el diagrama unifilar que Vatio extrajo del plano, con el flujo de energía. |
| 50 | Cierre con el edificio completo | Vatio · 7 recomendaciones, S/ 43 900 al año. Sin jerga. |
| 55 | Fin del recorrido | — |

> Antes de grabar: el paso de abril y setiembre necesita que la serie horaria (`hourly.json`, ~0,7 MB) ya se haya cargado; con el servidor local ocurre en un instante. Si el selector de meses aparece deshabilitado («Cargando el detalle…»), espera un segundo y recarga.

## 3. Texto del locutor (≈ 150 palabras, 55 s)

> **0–6 s** Esta tienda gasta más de cien mil soles al mes en luz, y su gerente no sabe por qué. Vatio extrae el plano eléctrico, lee cuatro millones y medio de lecturas y los recibos, y se lo explica.
>
> **6–14 s** Cada equipo del edificio brilla según lo que consume. Un clic en el chiller: cuánto gasta ahora y cuánto cuesta cada hora.
>
> **14–25 s** Y el mes también cuenta. En abril el recibo era de setenta y seis mil soles. En setiembre, casi el doble, con el mismo consumo: lo que cambió fue el precio de la energía, que costó más de tres veces por megavatio hora.
>
> **25–36 s** Las recomendaciones vienen ordenadas por plata. Cada una dice qué pasa, cuánto ahorra y qué hacer. Por ejemplo: bajar 25 kilovatios cuando la empresa eléctrica mide la potencia ahorra unos 18 mil soles al año.
>
> **36–45 s** Le preguntas en lenguaje normal: «¿y si arranco los chillers una hora más tarde?». Calcula con los datos, mueve la cámara y responde: unos seis mil soles al año.
>
> **45–55 s** Y este es el diagrama unifilar con el flujo de energía. Vatio: tu tienda, en energía. Siete recomendaciones, unos 44 mil soles al año, sin jerga.

(Las cifras son las de la muestra anonimizada: gasto S/ 107 646 al mes, abril S/ 75 946 y setiembre S/ 144 261 —1,9 veces—, precio de la energía US$ 39 → 128 por MWh —3,3 veces—, recomendación #1 S/ 17 900, simulación ≈ S/ 6 400, total S/ 43 900.)

## 4. Pitch de la Gran Final (4 min + 2 min de preguntas)

Pesos de la final: impacto en el negocio 50 %, viabilidad y prototipo 20 %, creatividad 20 %, uso de agentes 5 %, pitch 5 %. Por eso el pitch gasta casi todo el tiempo en **dinero** y **demo**.

| Min | Qué | Mensaje |
|---|---|---|
| 0:00–0:30 | Problema | La gerencia paga una factura que no puede leer; hasta USD 50 mil al año se pierden. En seis meses el precio de la energía se triplicó y nadie lo explicó. |
| 0:30–1:00 | Solución | Vatio cruza tres fuentes (plano, consumo, recibos) y las convierte en decisiones en soles. |
| 1:00–2:45 | **Demo en vivo** (`?demo=1` como respaldo) | Sigue el flujo MVP: edificio → clic en el chiller → **abril vs. setiembre en el reloj («mismo consumo, recibo ×1,9»)** → recomendación #1 → pregunta al agente → unifilar → botón «Tablero» (llega con el mismo mes y equipo). Dejar que la cámara y los resaltados hablen. |
| 2:45–3:30 | Impacto | ≈ 3 % del recibo en ahorro operativo, más la palanca de renegociar el precio de la energía. Cada cifra con rango y fórmula. |
| 3:30–4:00 | Viabilidad | Código abierto, corre en un portátil, piloto en una sede de Zeia con medidores reales; después multisede. |

Plan B si falla internet: el agente funciona en modo sin conexión con las mismas herramientas (`/api/health` → `llm: offline`). Plan C: `?demo=1` es un recorrido automático.

## 5. Preguntas probables del jurado (y respuestas honestas)

- **¿Cómo sé que el ahorro es real?** Cada hallazgo trae fórmula reproducible, rango conservador–optimista y nivel de confianza (`calc` en `findings.json`). Los supuestos están escritos en el hallazgo («qué tan seguros estamos»).
- **¿Qué hace el agente que un dashboard no?** Decide qué consultar, cruza fuentes que nadie cruza (recibo + plano + consumo), simula escenarios y responde en lenguaje de gerencia moviendo la cámara. Un dashboard no responde «¿y si…?».
- **¿El agente lee el DWG en vivo?** No, y conviene decirlo tal cual: el plano se procesó una vez (DWG → texto estructurado → catálogo y topología, con la jerarquía validada contra las correlaciones del CSV: p. ej. el tablero de aire = suma de sus 8 equipos, ±1 %). El agente consulta ese resultado con herramientas. Para otra sede se repite ese paso de extracción; es la parte que más conviene automatizar en un piloto.
- **¿Y las empresas con varias sedes?** El prototipo es de una sede (la que entregó el reto). El contrato de datos (catálogo, perfiles, recibos, hallazgos) ya es por sede, así que multisede es repetir el pipeline y añadir una vista comparativa; no está construido y no lo presentamos como tal.
- **¿Por qué subió la tarifa en julio?** Los recibos no lo dicen: muestran que el precio de la energía pasó de 39 a 104–128 US$/MWh con el consumo casi igual. Vatio lo señala (hallazgo de negociación, confianza baja) y recomienda preguntarlo a la comercializadora; no inventa una causa.
- **¿Y si el modelo se equivoca o inventa?** El agente solo habla con cifras que devuelven sus herramientas, y el prompt le exige admitir límites. En modo sin conexión no hay modelo: es determinista.
- **¿Por qué solo explica el 82 % del recibo?** Los medidores instalados cubren ≈ 82 % de lo facturado. Lo mostramos en la interfaz y lo convertimos en un hallazgo (ampliar la medición).
- **Las cifras anuales parten de abril–setiembre.** Es cierto (otoño–invierno en Lima); puede subestimar el verano. Está declarado en el resumen y en los supuestos.
- **¿Cómo escala a varias sedes?** La tubería es la misma: un catálogo de equipos y un dataset por sede. Hoy hay una sede piloto; la vista multisede es el siguiente paso.
- **¿Qué falta para producción?** Datos en línea (no archivos), temperatura para validar confort, y permisos para actuar sobre los equipos (hoy solo recomienda).
- **¿Los datos reales están en el repo?** No. `data/raw` y `data/processed` están ignorados por git; `data/sample` es una versión anonimizada.

## 6. Lista de verificación final (antes del miércoles 16:00)

- [ ] `npm run typecheck` y `npm test` pasan.
- [ ] `grep -rIlE "<identificadores del cliente>" . --exclude-dir=node_modules --exclude-dir=raw --exclude-dir=processed` no encuentra nada (hay un test que lo verifica sobre `data/sample`).
- [ ] Commits dentro de la ventana, con licencia MIT y el nombre del equipo en `LICENSE`.
- [ ] Video ≤ 1 min subido, PDF ≤ 7 láminas subido, repositorio enlazado en https://hackcis.lat/equipos/mi-equipo.
- [ ] (Final del sábado) Ensayar el pitch con cronómetro; probar el proyector a 1920×1080 y el plan B.
