# Vatio · el agente que lee tu factura de luz

> **HACK[CIS] UNI 2026 · Track IA & Energía (Zeia)** — *Agente de Eficiencia Energética*.
> Vatio lee el **diagrama unifilar**, el **consumo minuto a minuto** y los **recibos** de una tienda; la muestra como un **edificio 3D vivo** donde se ve qué equipo gasta cuánto, y le explica a la gerencia —sin jerga— **dónde se va la plata y qué hacer para ahorrarla**.

## Qué hace

| | |
|---|---|
| **Edificio 3D** | La tienda (4 pisos, azotea con chillers, patio con transformadores y generador). Cada pieza brilla según su consumo; un reloj reproduce cómo "respira" la tienda a lo largo del día. |
| **Hallazgos** | Recomendaciones ordenadas por soles de ahorro al año, con rango, esfuerzo, confianza, evidencias y pasos concretos. Cada cifra sale de los datos con fórmula reproducible. |
| **Agente (Vatio)** | Chat con herramientas: consulta el unifilar, los perfiles de consumo, los recibos y un simulador *what-if*; mueve la cámara y resalta equipos mientras explica. |
| **Unifilar animado** | El diagrama eléctrico que el agente "leyó", con flujo de energía por cada rama. |
| **Simulador** | "¿Y si arranco los chillers 1,5 h más tarde?" → ahorro anual en S/ con supuestos explícitos. |

Criterio del sponsor: **claridad para alguien sin conocimientos técnicos** — por eso cada hallazgo se cuenta como *qué pasa → cuánto cuesta → qué hacer → qué tan seguros estamos*.

## Cómo ejecutarlo

Requisitos: Node 22+, (opcional para regenerar datos) Python 3.12+ con [`uv`](https://docs.astral.sh/uv/).

```bash
npm install
cp server/.env.example server/.env   # opcional: completa el proveedor de IA para el agente en vivo
npm run dev                 # web en http://localhost:5173 · API en :8787
```

- **Con un proveedor de IA configurado** (en `server/.env`): el agente usa Claude con herramientas. Dos opciones: **Amazon Bedrock** (`VATIO_PROVIDER=bedrock` + `AWS_BEARER_TOKEN_BEDROCK`; Haiku 4.5 por defecto) o la **API directa** de Anthropic (`ANTHROPIC_API_KEY`; `claude-sonnet-5-5` por defecto). `VATIO_MODEL` cambia de modelo y `VATIO_LIMITE_USD` fija un tope de gasto.
- **Sin clave / sin internet**: modo offline determinista que usa las *mismas* herramientas y datos (garantiza la demo).
- **Datos anonimizados**: `npm run dev:sample` corre todo (servidor y web) sobre `data/sample/`, ideal para demos y capturas públicas.
- **Modo demo**: abre `http://localhost:5173/?demo=1` y Vatio hace solo un recorrido de ~1 minuto (reloj, clic en un equipo, hallazgo, unifilar, pregunta al agente). Pensado para grabar el video; ver `docs/09-entrega-y-pitch.md`.
- **Datos**: el repo incluye `data/sample/` (anonimizado). Si tienes los datos reales del reto en `data/raw/` (confidenciales, no versionados): `npm run data` los procesa a `data/processed/`, que tiene prioridad sobre la muestra.

## Arquitectura

```
CSV (4,5 M filas) + PDF (recibos) + catálogo/unifilar
        │  pipeline/  (Python · DuckDB)  → limpieza, series horarias, precios, hallazgos
        ▼
data/processed|sample/*.json  ◄── contrato en shared/types.ts
        │
        ├── server/ (Node · Hono) → /api/data · /api/simulate · /api/chat (SSE) · agente con herramientas
        └── web/    (React · R3F)  → escena 3D + HUD + chat + unifilar
```

Documentación: `contexto-agente/00-orquestador.md` (mapas rápidos del repo para agentes y nuevos integrantes), `docs/07-producto-y-arquitectura.md` (diseño), `docs/08-datos-y-metodologia.md` (metodología y supuestos), `docs/09-entrega-y-pitch.md` (video, pitch y preguntas del jurado), `server/README.md` (agente). Láminas de entrega: `docs/entrega/laminas.pdf`.

Pruebas: `npm test` (servidor y pipeline) y `npm run typecheck` (servidor + compilación de la web).

## Datos y confidencialidad

Los datos del reto son *«solo para tu equipo y solo para este reto»*: `data/raw/` y `data/processed/` están en `.gitignore`. `data/sample/` es una versión **anonimizada** (nombre genérico, magnitudes escaladas, sin números de suministro) que permite correr el prototipo y revisar el código.

## Honestidad de los datos

- Los medidores del CSV explican ≈ 82 % de la energía facturada; el resto son pérdidas o cargas sin medir. Vatio lo dice y lo convierte en una recomendación (ampliar la medición).
- Los ahorros se muestran como **rango** (conservador / base / optimista) y van **sin IGV**.
- Algunos rótulos del unifilar se interpretan (p. ej. "BAHP/BAHS" = bombas de agua helada); la interpretación está marcada como tal.

## Licencia

MIT — ver [LICENSE](LICENSE).
