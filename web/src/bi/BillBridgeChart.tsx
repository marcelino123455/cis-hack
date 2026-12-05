import { bridgeSentence, fmtSoles, fmtSolesSigned, type BillBridge, type BridgeCause } from '@shared/billBridge'
import { monthLongLabel } from '@shared/months'
import { useElementWidth } from '../ui/hud/kit'

const monthName = (month: string) => monthLongLabel(month).toLowerCase()

interface Column {
  key: string
  /** Etiqueta de categoría en 1–2 líneas para el modo vertical. */
  lines: string[]
  /** Etiqueta en una línea para el modo horizontal (pantallas estrechas). */
  fullLabel: string
  /** Valor formateado en soles. */
  valueText: string
  start: number
  end: number
  isTotal: boolean
  isDominant: boolean
  delta: number
  fill: string
  labelColor: string
  boldLabel: boolean
}

const TOTAL_FROM_FILL = 'rgb(8 145 178 / 0.72)'
const TOTAL_TO_FILL = 'var(--color-cool)'
const HOT_FILL = 'var(--color-hot)'
const SAVE_STRONG_FILL = 'var(--color-volt)'
const SAVE_MUTED_FILL = 'rgb(11 143 124 / 0.45)'
const MIXED_UP_FILL = 'rgb(180 83 9 / 0.55)'
const MUTED_UP_FILL = 'rgb(148 163 184 / 0.48)'
const ZERO_FILL = 'var(--color-line-strong)'

const SHORT_LINES: Record<BridgeCause, string[]> = {
  consumo: ['Consumo'],
  precio: ['Precio de', 'la energía'],
  potencia: ['Cargo por', 'potencia'],
  cargos: ['Peajes y', 'otros cargos'],
}

function buildColumns(bridge: BillBridge): Column[] {
  const fromName = monthName(bridge.fromMonth)
  const toName = monthName(bridge.toMonth)
  const cols: Column[] = [
    {
      key: 'from',
      lines: ['Recibo de', fromName],
      fullLabel: `Recibo de ${fromName}`,
      valueText: fmtSoles(bridge.fromPEN),
      start: 0,
      end: bridge.fromPEN,
      isTotal: true,
      isDominant: false,
      delta: bridge.fromPEN,
      fill: TOTAL_FROM_FILL,
      labelColor: 'var(--color-ink)',
      boldLabel: true,
    },
  ]

  let running = bridge.fromPEN
  for (const step of bridge.steps) {
    const start = running
    const end = running + step.deltaPEN
    running = end
    const isDominant = bridge.dominant === step.cause
    const isZero = step.deltaPEN === 0
    const isDown = step.deltaPEN < 0

    let fill: string
    let labelColor: string
    if (isZero) {
      fill = ZERO_FILL
      labelColor = 'var(--color-ink-3)'
    } else if (isDown) {
      fill = isDominant ? SAVE_STRONG_FILL : SAVE_MUTED_FILL
      labelColor = 'var(--color-volt)'
    } else if (isDominant) {
      fill = HOT_FILL
      labelColor = 'var(--color-hot)'
    } else if (bridge.dominant === 'mixto') {
      fill = MIXED_UP_FILL
      labelColor = 'var(--color-ink-2)'
    } else {
      fill = MUTED_UP_FILL
      labelColor = 'var(--color-ink-2)'
    }

    cols.push({
      key: step.cause,
      lines: SHORT_LINES[step.cause],
      fullLabel: step.label,
      valueText: fmtSolesSigned(step.deltaPEN),
      start,
      end,
      isTotal: false,
      isDominant,
      delta: step.deltaPEN,
      fill,
      labelColor,
      boldLabel: isDominant || isDown,
    })
  }

  cols.push({
    key: 'to',
    lines: ['Recibo de', toName],
    fullLabel: `Recibo de ${toName}`,
    valueText: fmtSoles(bridge.toPEN),
    start: 0,
    end: bridge.toPEN,
    isTotal: true,
    isDominant: false,
    delta: bridge.toPEN,
    fill: TOTAL_TO_FILL,
    labelColor: 'var(--color-ink)',
    boldLabel: true,
  })

  return cols
}

function VerticalBridge({ cols, width, ariaLabel }: { cols: Column[]; width: number; ariaLabel: string }) {
  const padTop = 38
  const plotH = 176
  const baseY = padTop + plotH
  const padBottom = 52
  const svgH = baseY + padBottom
  const padX = 8
  const innerW = Math.max(1, width - padX * 2)
  const band = innerW / cols.length
  const barW = Math.min(62, Math.max(24, band * 0.54))

  const allY = cols.flatMap((c) => [c.start, c.end])
  const minVal = Math.min(0, ...allY)
  const maxVal = Math.max(1, ...allY) * 1.06
  const span = Math.max(1, maxVal - minVal)
  const yOf = (v: number) => baseY - ((v - minVal) / span) * plotH
  const zeroY = yOf(0)

  const cx = (i: number) => padX + (i + 0.5) * band

  // Calculamos las geometrías de barra y resolvemos cualquier solape entre etiquetas adyacentes.
  const rects = cols.map((col, i) => {
    const x = cx(i)
    const yStart = yOf(col.start)
    const yEnd = yOf(col.end)
    const rawTop = Math.min(yStart, yEnd)
    const rawH = Math.abs(yEnd - yStart)
    const isZero = !col.isTotal && col.delta === 0
    const h = isZero ? 2 : Math.max(5, rawH)
    // Si la barra se ensanchó por altura mínima, la anclamos en el origen para que el conector encaje.
    let top = rawTop
    if (!isZero && rawH < 5) {
      top = col.delta < 0 ? yStart : yStart - 5
    }
    const bottom = top + h
    // Preferimos poner las etiquetas negativas debajo si caben sobre la línea base; si no, arriba.
    const preferBelow = !col.isTotal && col.delta < 0 && bottom + 20 < zeroY
    const labelY = preferBelow ? bottom + 17 : top - 9
    const estW = col.valueText.length * 7.8 + 8
    return { col, i, x, yStart, yEnd, top, bottom, h, isZero, labelY, estW, preferBelow }
  })

  // Ajuste de etiquetas para evitar solape cuando dos barras vecinas están a la misma altura (p. ej. pasos pequeños o 0).
  for (let i = 1; i < rects.length; i++) {
    const prev = rects[i - 1]
    const curr = rects[i]
    const closeX = Math.abs(curr.x - prev.x) < (curr.estW + prev.estW) / 2 + 6
    if (closeX && Math.abs(curr.labelY - prev.labelY) < 18) {
      const belowY = curr.bottom + 17
      const abovePrev = prev.labelY - 18
      if (!curr.col.isTotal && !curr.preferBelow && belowY < zeroY - 4) {
        curr.labelY = belowY
      } else if (abovePrev >= 15) {
        curr.labelY = Math.min(curr.labelY, abovePrev)
      } else if (belowY < zeroY - 4) {
        curr.labelY = belowY
      }
    }
    curr.labelY = Math.max(15, curr.labelY)
  }

  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      width="100%"
      height={svgH}
      viewBox={`0 0 ${width} ${svgH}`}
      className="block w-full select-none"
    >
      {/* Línea base en cero */}
      <line x1={padX} x2={width - padX} y1={zeroY + 0.5} y2={zeroY + 0.5} stroke="rgb(31 41 46 / 0.16)" />

      {/* Conectores punteados entre barras consecutivas */}
      {rects.slice(0, -1).map((r, i) => {
        const next = rects[i + 1]
        const levelY = r.yEnd
        return (
          <line
            key={`conn-${r.col.key}`}
            x1={r.x + barW / 2 + 2}
            x2={next.x - barW / 2 - 2}
            y1={levelY}
            y2={levelY}
            stroke="rgb(31 41 46 / 0.20)"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        )
      })}

      {/* Barras y etiquetas directas */}
      {rects.map((r) => {
        // Evitamos cortar las etiquetas de los extremos si el valor es ancho.
        const half = r.estW / 2
        const labelX = Math.min(width - half - 2, Math.max(half + 2, r.x))
        return (
          <g key={r.col.key}>
            <rect
              x={r.x - barW / 2}
              y={r.top}
              width={barW}
              height={r.h}
              rx={r.isZero ? 1 : Math.min(5, r.h / 2)}
              fill={r.col.fill}
            />
            <text
              x={labelX}
              y={r.labelY}
              textAnchor="middle"
              fontSize={13}
              fontWeight={r.col.boldLabel ? 650 : 500}
              fill={r.col.labelColor}
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {r.col.valueText}
            </text>
            {r.col.lines.map((ln, idx) => (
              <text
                key={idx}
                x={r.x}
                y={baseY + 20 + idx * 16}
                textAnchor="middle"
                fontSize={13}
                fontWeight={r.col.isDominant || r.col.isTotal ? 600 : 400}
                fill={r.col.isDominant ? 'var(--color-ink)' : 'var(--color-ink-2)'}
              >
                {ln}
              </text>
            ))}
          </g>
        )
      })}
    </svg>
  )
}

function HorizontalBridge({ cols, ariaLabel }: { cols: Column[]; ariaLabel: string }) {
  const rowH = 52
  const barH = 14
  const topPad = 4
  const svgH = topPad + cols.length * rowH

  const allX = cols.flatMap((c) => [c.start, c.end])
  const minVal = Math.min(0, ...allX)
  const maxVal = Math.max(1, ...allX) * 1.04
  const span = Math.max(1, maxVal - minVal)
  const pctOf = (v: number) => ((v - minVal) / span) * 100

  // Coordenadas en % sin viewBox: las etiquetas conservan 13 px reales en cualquier ancho (incluido 320 px) y nunca se recortan.
  const rows = cols.map((col, i) => {
    const rowY = topPad + i * rowH
    const barY = rowY + 24
    const pStart = pctOf(col.start)
    const pEnd = pctOf(col.end)
    const isZero = !col.isTotal && col.delta === 0
    const rawW = Math.abs(pEnd - pStart)
    const wPct = isZero ? 0.8 : Math.max(1.6, rawW)
    let leftPct = Math.min(pStart, pEnd)
    if (!isZero && rawW < 1.6) {
      leftPct = col.delta < 0 ? Math.max(0, pStart - 1.6) : Math.min(100 - 1.6, pStart)
    }
    return { col, rowY, barY, pStart, pEnd, leftPct, wPct, isZero }
  })

  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      width="100%"
      height={svgH}
      className="block w-full select-none"
    >
      {/* Conectores verticales entre el final de cada paso y el inicio del siguiente */}
      {rows.slice(0, -1).map((r, i) => {
        const next = rows[i + 1]
        const xStr = `${r.pEnd.toFixed(2)}%`
        return (
          <line
            key={`hconn-${r.col.key}`}
            x1={xStr}
            x2={xStr}
            y1={r.barY + barH + 1}
            y2={next.barY - 1}
            stroke="rgb(31 41 46 / 0.18)"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        )
      })}

      {rows.map((r) => (
        <g key={r.col.key}>
          <text
            x="0"
            y={r.rowY + 16}
            fontSize={13}
            fontWeight={r.col.isDominant || r.col.isTotal ? 600 : 400}
            fill={r.col.isDominant || r.col.isTotal ? 'var(--color-ink)' : 'var(--color-ink-2)'}
          >
            {r.col.fullLabel}
          </text>
          <text
            x="100%"
            y={r.rowY + 16}
            textAnchor="end"
            fontSize={13}
            fontWeight={r.col.boldLabel ? 650 : 500}
            fill={r.col.labelColor}
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {r.col.valueText}
          </text>
          {/* Pista sutil para ubicar dónde cae cada tramo */}
          <rect x="0" y={r.barY} width="100%" height={barH} rx={4} fill="rgb(31 41 46 / 0.045)" />
          <rect
            x={`${r.leftPct.toFixed(2)}%`}
            y={r.barY}
            width={`${r.wPct.toFixed(2)}%`}
            height={barH}
            rx={r.isZero ? 1 : 4}
            fill={r.col.fill}
          />
        </g>
      ))}
    </svg>
  )
}

export function BillBridgeChart({ bridge, headingId }: { bridge: BillBridge; headingId?: string }) {
  const [ref, width] = useElementWidth<HTMLDivElement>()
  const sentence = bridgeSentence(bridge)
  const cols = buildColumns(bridge)
  const stable = bridge.dominant === 'estable'
  // Pasamos a barras horizontales en anchos estrechos para que las 6 etiquetas de 13 px nunca se solapen ni se corten.
  const horizontal = width > 0 && width < 580

  return (
    <div className="vatio-bridge">
      <header className="vatio-bridge-head">
        {stable ? (
          <>
            <h3 id={headingId} className="vatio-bridge-title">El recibo casi no cambió</h3>
            <p className="vatio-bridge-sub">{sentence}</p>
          </>
        ) : (
          <h3 id={headingId} className="vatio-bridge-title">{sentence}</h3>
        )}
      </header>
      <div ref={ref} className="vatio-bridge-plot">
        {width > 0 && (horizontal
          ? <HorizontalBridge cols={cols} ariaLabel={sentence} />
          : <VerticalBridge cols={cols} width={width} ariaLabel={sentence} />)}
      </div>
      <p className="vatio-bridge-note">Montos en soles, sin IGV.</p>
    </div>
  )
}
