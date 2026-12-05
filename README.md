# Vatio · plataforma agéntica de analytics para energía

> **HACK[CIS] UNI 2026 · Track IA & Energía (Zeia)** — *Agente de Eficiencia Energética*.
> Vatio no es un tablero más: es un **agente de IA con herramientas** que lee el **diagrama unifilar**, el **consumo minuto a minuto** y los **recibos** de una cadena de tiendas, decide qué consultar, calcula, **verifica sus cifras** y le explica a la gerencia —sin jerga, por texto o hablando— **dónde se va la plata y qué hacer para ahorrarla**.

## Qué hace

| | |
|---|---|
| **Mapa de tiendas** | Una gerencia multisede ve sus 11 tiendas ordenadas por la plata que se puede dejar de perder al mes. Solo la tienda piloto tiene datos conectados; las demás se rotulan «cifras de demostración». El agente navega: «muéstrame Jockey Plaza». |
| **Edificio 3D + modo atención** | La tienda en 3D (4 pisos, azotea con chillers, patio con transformadores y generador). Cada equipo brilla según lo que gasta y tres focos rojos marcan los mayores ahorros directos, cada uno con su acción. |
| **Recomendaciones accionables** | Siete recomendaciones ordenadas por soles al año, en rango (conservador / base / optimista), con **qué hacer, quién lo hace y cómo comprobaremos el ahorro**; incluso se copia la orden lista para Operaciones. |
| **El mes como eje común** | Un selector de mes cambia a la vez el 3D, el diagrama, el tablero, el chat y la voz. **El recibo casi se duplicó con el mismo consumo porque el precio de la energía se triplicó**: la cascada del recibo reparte el cambio en soles (consumo, precio, pico, cargos) y el agente no inventa causas que el recibo no explica. |
| **Diagrama unifilar con razonamiento** | El diagrama eléctrico animado. El agente razona sobre él: «¿qué cuelga del tablero de aire?», «¿qué se apaga si falla el transformador 2?» y lo resalta. |
| **Tablero de BI (`/bi`)** | Otra lente del mismo producto: KPIs, consumo por mes y por equipo, y un **Analizador** donde se pide un gráfico en español («solo el piso 2», «ahora en soles»). La IA nunca escribe código ni consultas: solo llena una ficha que el servidor valida (con reglas de respaldo sin IA). |
| **Agente con herramientas** | Más de 20 herramientas validadas (recibos, consumo, plano, comparar meses, pronóstico con prueba retroactiva, simulador *what-if*, navegación). Cada respuesta tiene **«Ver fuentes»**, «Explícamelo más simple» y gráficos que se guardan en «Mi tablero». |
| **Conversación por voz** | «Hablar» (tecla `V`): se le pregunta con la voz, **Sol** transcribe, el agente razona y Vatio responde hablando mientras la **cámara 3D vuela al equipo** y los gráficos aparecen como diapositivas. Sin micrófono o sin saldo, todo sigue por escrito. |
| **Cifras verificadas** | Los datos viven en SQLite; `verify-figures` contrasta con SQL independiente la API y las herramientas (más de mil comprobaciones, 0 fallas) y `verify-chat` comprueba que **lo que escribe el modelo coincide con las fuentes**. Hay modo sin conexión determinista y tope de gasto de IA. |

Criterio del sponsor: **claridad para alguien sin conocimientos técnicos** — por eso cada hallazgo se cuenta como *qué pasa → cuánto cuesta → qué hacer → qué tan seguros estamos*.

## Cómo ejecutarlo

Requisitos: Node 22+, (opcional para regenerar datos) Python 3.12+ con [`uv`](https://docs.astral.sh/uv/).

```bash
npm install
cp server/.env.example server/.env   # opcional: completa el proveedor de IA y la clave de voz
npm run dev                 # web en http://localhost:5173 · API en :8787 (usa data/processed si existe, si no la muestra)
npm run dev:sample          # lo mismo sobre data/sample (anonimizada): para capturas y demos públicas
```

- **IA en vivo** (en `server/.env`): **Amazon Bedrock** (`VATIO_PROVIDER=bedrock` + `AWS_BEARER_TOKEN_BEDROCK`) o la **API directa** de Anthropic (`ANTHROPIC_API_KEY`). `VATIO_MODEL` cambia de modelo y `VATIO_LIMITE_USD` fija un tope de gasto compartido por chat y BI.
- **Voz** (`SOL_API_KEY`): la conversación por voz usa Sol (texto a voz y transcripción). Sin clave, el modo voz sigue por escrito con subtítulos.
- **Sin clave / sin internet**: modo sin conexión determinista que usa las *mismas* herramientas y datos. El mapa inicial necesita internet para sus mosaicos; sin red, abre directamente `http://localhost:5173/?site=centro-civico`.
- **Recorrido automático**: `http://localhost:5173/?demo=1` (~1 minuto) es el respaldo del guion de la demo.
- **Datos**: el repo incluye `data/sample/` (anonimizado). Con los datos reales del reto en `data/raw/` (confidenciales, no versionados): `npm run data` los procesa a `data/processed/`, que tiene prioridad sobre la muestra.

### Verificación

```bash
npm test -w server          # servidor (node:test): solo requiere Node
npm test                    # servidor + pipeline (pytest): requiere además Python y uv
npm run typecheck           # servidor + compilación de la web
cd server
node --import tsx scripts/verify-figures.ts --dir ../data/sample     # SQL independiente vs API y herramientas (sin modelo)
# Los dos siguientes necesitan el servidor en marcha (npm run dev:sample) y una clave de IA en server/.env; gastan centavos.
# Sin data/processed usan la muestra pública automáticamente.
node --import tsx scripts/verify-chat.ts                              # lo que responde el chatbot vs las fuentes
node --import tsx scripts/eval-jurado.ts                              # preguntas del jurado con el modelo real
```

### Grabar la demo y las láminas (con GPU)

`scripts/demo/` automatiza un navegador a pantalla completa, graba la pantalla con `gpu-screen-recorder` y monta dos videos (con y sin audio) y las láminas en PDF. Las cifras salen del dataset en ejecución y **todo lo generado con datos reales va a `entrega-real/` (ignorada por git)**. Ver `docs/09-entrega-y-pitch.md`.

## Arquitectura

```
CSV (4,5 M filas) + PDF (recibos) + catálogo/unifilar
        │  pipeline/  (Python · DuckDB)  → limpieza, series horarias, precios, hallazgos → JSON + vatio.sqlite
        ▼
data/processed|sample/   ◄── contrato en shared/types.ts
        │
        ├── server/ (Node · Hono) → /api/data · /api/simulate · /api/chat (SSE) · /api/bi · /api/voice
        │        └─ agente (Claude): ciclo de herramientas validadas con zod → cifras que salen SOLO de las herramientas
        └── web/    (React · three.js) → mapa · edificio 3D · unifilar · tablero /bi · chat · voz
```

Documentación: `AGENTS.md` y `contexto-agente/00-orquestador.md` (índice y mapas del repo para agentes y nuevos integrantes), `docs/07-producto-y-arquitectura.md` (diseño), `docs/08-datos-y-metodologia.md` (metodología y supuestos), `docs/09-entrega-y-pitch.md` (video, láminas, pitch y preguntas del jurado), `docs/10-simplificacion-y-flujo-mvp.md` (reglas de la interfaz y revisión HCI/UX), `docs/11-voz-sol.md` (voz). Láminas de entrega: `docs/entrega/laminas.pdf`.

## Datos y confidencialidad

Los datos del reto son *«solo para tu equipo y solo para este reto»*: `data/raw/` y `data/processed/` están en `.gitignore`, igual que `entrega-real/` (video, láminas y capturas con datos reales). `data/sample/` es una versión **anonimizada** (nombre genérico, magnitudes escaladas, sin números de suministro) que permite correr el prototipo y revisar el código.

## Honestidad de los datos

- Los medidores del CSV explican ≈ 82 % de la energía facturada; el resto son pérdidas o cargas sin medir. Vatio lo dice y lo convierte en una recomendación (ampliar la medición).
- Los ahorros se muestran como **rango** (conservador / base / optimista) y van **sin IGV**; la cifra anual proyecta abril–setiembre (sin verano).
- Algunos rótulos del unifilar se interpretan (p. ej. "BAHP/BAHS" = bombas de agua helada); la interpretación está marcada como tal.
- Las cifras de las otras 10 tiendas del mapa son de demostración y así se rotulan siempre.

## Licencia

MIT — ver [LICENSE](LICENSE).
