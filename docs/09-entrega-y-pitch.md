# Entrega, video y pitch

> Plazo de entrega: **miércoles 2 de diciembre de 2026, 4:00 p. m. (hora de Lima)**, en https://hackcis.lat/equipos/mi-equipo. Solo cuentan los commits hechos dentro de la ventana (del sábado 28 de noviembre 00:00 al miércoles 2 de diciembre 16:00).

## 1. Qué se entrega y dónde está cada cosa

| Pieza | Estado | Dónde |
|---|---|---|
| Repositorio (MIT) | Código completo; falta hacer los commits | raíz del repo, `LICENSE`, `README.md` |
| Láminas en PDF (≤ 7 de contenido) | Listo. 8 páginas 16:9 (portada + 7 de contenido) | `docs/entrega/laminas.pdf` (fuente editable: `docs/entrega/laminas.html`) |
| Video demo (≤ 1 min) | Pendiente de grabar. Recorrido automático de respaldo | ver §2 |

**El despliegue de Vercel para los jurados usa los datos reales** (`data/processed`, decisión del 2026-12-02; debe ser privado). Las láminas y el video públicos usan el dataset **anonimizado** (`data/sample`): `AGENTS.md` prohíbe mostrar capturas de los datos reales del reto. Si Zeia autoriza mostrar las cifras reales, basta ejecutar `npm run dev` (usa `data/processed`) y repetir las capturas con `scripts/shot.sh`.

**Láminas (2026-12-02).** La portada muestra el modo atención. La lámina 4, «De la cadena a la tienda», muestra el mapa con las cifras de demostración identificadas. La 5 compara meses y la 6 muestra una respuesta del agente sobre la muestra anonimizada.

## 2. Grabar el video de 1 minuto

```bash
npm install
npm run dev:sample                         # servidor + web con los datos anonimizados
# opcional, para que el agente use Claude en vivo (si no, responde en modo sin conexión, con las mismas cifras):
#   copia server/.env.example a server/.env y completa el proveedor antes de npm run dev:sample:
#   Bedrock (el del equipo): VATIO_PROVIDER=bedrock + AWS_BEARER_TOKEN_BEDROCK; o API directa: ANTHROPIC_API_KEY
```

Graba el recorrido manual desde `http://localhost:5173/` en Chrome a pantalla completa. Ensaya la respuesta del agente y recorta las esperas para dejar el video en unos 55 segundos.

| Tiempo | Qué mostrar |
|---|---|
| 0–10 s | Mapa de las 11 tiendas, marcadores, gasto mensual y pérdida evitable. Señala la etiqueta «Cifras de demostración». |
| 10–21 s | Abre el chat y escribe «Muéstrame Jockey Plaza». Deja que el mapa se acerque y abra el edificio. |
| 21–32 s | Muestra el aviso «Tienda de demostración» y los tres focos rojos de la maqueta piloto. |
| 32–47 s | Pulsa «Ver qué hacer» en el primer foco. La cámara se acerca y el detalle explica el problema, el ahorro anual y la acción. |
| 47–55 s | Pulsa Esc para volver a la vista general y cierra con las recomendaciones y el ahorro anual de la muestra piloto. |

**Respaldo.** `?demo=1` dura 54 s desde el inicio del recorrido. Enfoca Jockey Plaza, abre automáticamente la piloto, muestra el modo atención y un detalle, compara abril con setiembre y luego pregunta al agente por el horario del aire. `&captions=0` oculta sus subtítulos.

## 3. Texto del locutor (55 s)

> **0–10 s** Vatio abre con once tiendas Oechsle. La gerencia ve cuánto gasta la cadena en luz y dónde puede ahorrar. Diez tiendas usan cifras de demostración.
>
> **10–21 s** Le pido «Muéstrame Jockey Plaza». Vatio ubica la tienda en el mapa y abre el edificio.
>
> **21–32 s** El aviso indica que vemos la maqueta de la piloto. Los tres focos rojos señalan los problemas con mayor ahorro directo en los datos de muestra.
>
> **32–47 s** Abro el primero. Se encienden demasiados equipos juntos. Pídele a mantenimiento que los encienda por turnos. El ahorro estimado es de unos dieciocho mil soles al año.
>
> **47–55 s** Vuelvo a la vista general. La muestra piloto reúne siete recomendaciones y casi cuarenta y cuatro mil soles de ahorro anual estimado.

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
