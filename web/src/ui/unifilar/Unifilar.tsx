import { useCallback, useMemo, useRef, useState } from 'react'
import type { JSX, KeyboardEvent, MouseEvent } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { X } from 'lucide-react'
import type { Equipment, Profiles, Topology } from '@shared/types'
import { useUI } from '../../store'
import type { DayType } from '../../store'
import { useDataset, useMonthFacts } from '../../data/useDataset'
import { GROUP_COLOR, HEAT_STOPS, fmtKw, fmtPEN, heat } from '../../theme'
import { EquipmentIcon } from './icons'
import { useHud } from '../hud/layout'
import { CHAT_W, EDGE, LEFT_W } from '../hud/model'
import { EQUIP_PANEL_W } from '../hud/EquipmentPanel'
import { plainDescription, plainName, plainShort } from '../plainNames'
import { COL_STEP, NODE_W, computeUnifilarLayout } from './layout'
import './unifilar.css'

// Las etiquetas de 15 unidades SVG se mantienen por encima de 13 px al reducir el diagrama.
const MIN_DIAGRAM_SCALE = 0.87
const ACCENT = 'var(--color-volt)'
const GRID_LINE = 'rgb(31 41 46 / 0.12)'

const HEAT_GRADIENT_CSS = `linear-gradient(90deg, ${HEAT_STOPS.map(
  ([stop, color]) => `${color} ${Math.round(stop * 100)}%`,
).join(', ')})`

function sampleProfileKw(
  profiles: Profiles | undefined,
  id: string,
  dayType: DayType,
  hour: number,
): number | null {
  const profile = profiles?.[id]
  if (!profile) return null
  const series = profile[dayType]
  if (!series || series.length === 0) return null
  const wrapped = ((hour % 24) + 24) % 24
  const h0 = Math.floor(wrapped) % 24
  const h1 = (h0 + 1) % 24
  const frac = wrapped - Math.floor(wrapped)
  const v0 = series[h0] ?? 0
  const v1 = series[h1] ?? v0
  return Math.max(0, v0 + (v1 - v0) * frac)
}

/**
 * Máximo global para normalizar la rampa de calor del diagrama.
 * Usa `profilesAll` (todo el periodo) y toma el máximo con el mes activo para que la escala
 * de colores sea comparable entre meses (un mes tranquilo no se «infla» al rojo) sin pasar de 1.
 */
function computeGlobalKwMax(profilesAll: Profiles | undefined, profiles: Profiles | undefined): number {
  let maxVal = 0
  for (const src of profilesAll && profilesAll !== profiles ? [profilesAll, profiles] : [profiles]) {
    if (!src) continue
    for (const key of Object.keys(src)) {
      const p = src[key]
      for (const v of p.weekday) {
        if (v > maxVal) maxVal = v
      }
      for (const v of p.weekend) {
        if (v > maxVal) maxVal = v
      }
    }
  }
  return maxVal > 0 ? maxVal : 100
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars - 1).trimEnd()}…`
}

/**
 * Estima el flujo eléctrico de nodos sin medidor sumando sus hijos medidos
 * únicamente para animar las líneas de acometida.
 */
function buildEffectiveFlowMap(
  topology: Topology,
  measuredKw: Record<string, number | null>,
): Record<string, number> {
  const childrenMap = new Map<string, string[]>()
  for (const edge of topology.edges) {
    const list = childrenMap.get(edge.from) ?? []
    list.push(edge.to)
    childrenMap.set(edge.from, list)
  }

  const memo: Record<string, number> = {}
  const visiting = new Set<string>()

  const resolve = (nodeId: string): number => {
    if (nodeId in memo) return memo[nodeId]
    const direct = measuredKw[nodeId]
    if (direct !== null && direct !== undefined) {
      memo[nodeId] = direct
      return direct
    }
    if (visiting.has(nodeId)) return 0
    visiting.add(nodeId)
    const children = childrenMap.get(nodeId) ?? []
    let sum = 0
    for (const cid of children) {
      sum += resolve(cid)
    }
    visiting.delete(nodeId)
    memo[nodeId] = sum
    return sum
  }

  for (const n of topology.nodes) {
    resolve(n.id)
  }
  return memo
}

interface TooltipAnchor {
  id: string
  x: number
  y: number
  containerWidth: number
  containerHeight: number
  viaKeyboard: boolean
}

function UnifilarSkeleton(): JSX.Element {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-8">
      <svg
        viewBox="0 0 720 340"
        preserveAspectRatio="xMidYMid meet"
        className="max-h-[340px] w-full max-w-[720px]"
        aria-hidden="true"
      >
        <g stroke={GRID_LINE} strokeWidth="2" fill="none" strokeDasharray="6 6">
          <path d="M 140 170 L 210 170" />
          <path d="M 330 170 L 365 170 L 365 95 L 400 95" />
          <path d="M 330 170 L 365 170 L 365 245 L 400 245" />
          <path d="M 520 95 L 555 95 L 555 60 L 585 60" />
          <path d="M 520 95 L 555 95 L 555 130 L 585 130" />
          <path d="M 520 245 L 555 245 L 555 210 L 585 210" />
          <path d="M 520 245 L 555 245 L 555 280 L 585 280" />
        </g>
        {[
          { x: 20, y: 146 },
          { x: 210, y: 146 },
          { x: 400, y: 71 },
          { x: 400, y: 221 },
          { x: 585, y: 36 },
          { x: 585, y: 106 },
          { x: 585, y: 186 },
          { x: 585, y: 256 },
        ].map((box, idx) => (
          <rect
            key={idx}
            x={box.x}
            y={box.y}
            width={120}
            height={48}
            rx={11}
            fill="rgb(31 41 46 / 0.05)"
            stroke={GRID_LINE}
            className="unifilar-skeleton-pulse"
          />
        ))}
      </svg>
      <p className="text-[14px] text-ink-3">Cargando el diagrama…</p>
    </div>
  )
}

export function UnifilarView(): JSX.Element {
  const reducedMotion = useReducedMotion()

  const view = useUI((s) => s.view)
  const hour = useUI((s) => s.hour)
  const dayType = useUI((s) => s.dayType)
  const metric = useUI((s) => s.metric)
  const selectedId = useUI((s) => s.selectedId)
  const chatOpen = useUI((s) => s.chatOpen)
  const leftOpen = useHud((s) => s.leftOpen)
  const advanced = useHud((s) => s.advanced)
  const hoveredId = useUI((s) => s.hoveredId)
  const highlightIds = useUI((s) => s.highlightIds)
  const highlightLabel = useUI((s) => s.highlightLabel)
  const select = useUI((s) => s.select)
  const hover = useUI((s) => s.hover)
  const clearHighlight = useUI((s) => s.clearHighlight)

  const topology = useDataset((s) => s.topology)
  const profiles = useDataset((s) => s.profiles)
  const profilesAll = useDataset((s) => s.profilesAll)
  const byId = useDataset((s) => s.byId)
  const summary = useDataset((s) => s.summary)
  const monthFacts = useMonthFacts()

  const containerRef = useRef<HTMLDivElement | null>(null)
  const [tooltip, setTooltip] = useState<TooltipAnchor | null>(null)

  const layout = useMemo(
    () => (topology ? computeUnifilarLayout(topology) : null),
    [topology],
  )

  const kwMax = useMemo(() => computeGlobalKwMax(profilesAll, profiles), [profilesAll, profiles])

  const measuredKwByNode = useMemo(() => {
    const map: Record<string, number | null> = {}
    if (!topology) return map
    for (const node of topology.nodes) {
      const eq: Equipment | undefined = byId[node.equipmentId]
      const isMeasured = eq ? eq.measured : Boolean(profiles?.[node.equipmentId])
      map[node.id] = isMeasured
        ? sampleProfileKw(profiles, node.equipmentId, dayType, hour)
        : null
    }
    return map
  }, [topology, byId, profiles, dayType, hour])

  const effectiveFlowByNode = useMemo(() => {
    if (!topology) return {}
    return buildEffectiveFlowMap(topology, measuredKwByNode)
  }, [topology, measuredKwByNode])

  const highlightSet = useMemo(() => new Set(highlightIds), [highlightIds])
  const hasHighlight = highlightIds.length > 0
  const marginalPrice = monthFacts?.marginalPENperKwh ?? summary?.money.marginalPricePerKwhPEN

  const updateTooltipFromPointer = useCallback(
    (equipmentId: string, e: MouseEvent<SVGGElement>) => {
      const rect = containerRef.current?.getBoundingClientRect()
      if (!rect) return
      setTooltip({
        id: equipmentId,
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        containerWidth: rect.width,
        containerHeight: rect.height,
        viaKeyboard: false,
      })
    },
    [],
  )

  const handleNodeFocus = useCallback(
    (equipmentId: string) => {
      hover(equipmentId)
      const rect = containerRef.current?.getBoundingClientRect()
      setTooltip({
        id: equipmentId,
        x: 16,
        y: 16,
        containerWidth: rect?.width ?? 640,
        containerHeight: rect?.height ?? 620,
        viaKeyboard: true,
      })
    },
    [hover],
  )

  const handleNodeLeave = useCallback(() => {
    hover(null)
    setTooltip(null)
  }, [hover])

  const handleNodeKeyDown = useCallback(
    (equipmentId: string, e: KeyboardEvent<SVGGElement>) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        select(equipmentId)
      }
    },
    [select],
  )

  const hoveredEquipment: Equipment | undefined = tooltip ? byId[tooltip.id] : undefined
  const tooltipLeft = tooltip
    ? tooltip.viaKeyboard
      ? 16
      : Math.max(12, Math.min(tooltip.x + 16, tooltip.containerWidth - 296))
    : 16
  const tooltipTop = tooltip
    ? tooltip.viaKeyboard
      ? Math.max(52, tooltip.containerHeight - 156)
      : tooltip.y > tooltip.containerHeight - 168
        ? Math.max(52, tooltip.y - 148)
        : tooltip.y + 16
    : 52

  return (
    <AnimatePresence>
      {view === 'unifilar' && (
        <motion.section
          key="vatio-unifilar-view"
          aria-label="Diagrama eléctrico"
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.985 }}
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.985 }}
          transition={{ duration: reducedMotion ? 0.14 : 0.24, ease: [0.22, 1, 0.36, 1] as const }}
          className="unifilar-stage glass pointer-events-auto z-20 flex flex-col overflow-hidden transition-[left,right,bottom] duration-300 ease-out"
          style={{
            left: leftOpen ? EDGE + LEFT_W + EDGE : EDGE + 44 + EDGE,
            right: chatOpen ? CHAT_W + EDGE * 2 : selectedId ? EQUIP_PANEL_W + EDGE * 2 : EDGE,
            bottom: advanced ? 156 : 122,
          }}
        >
          {/* Línea sutil superior */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-volt/35 to-transparent"
          />

          {/* Cabecera y leyenda mínima */}
          <header className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
            <h2 className="text-[16px] font-semibold text-ink">Diagrama eléctrico</h2>
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              {highlightLabel && hasHighlight && (
                <button
                  type="button"
                  onClick={clearHighlight}
                  title="Quitar resaltado"
                  className="inline-flex min-h-10 max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-volt/40 bg-volt-fill/20 px-2.5 py-0.5 text-[13px] font-medium text-[#0f171b] transition-colors hover:bg-volt-fill/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt"
                >
                  <span className="max-w-[180px] truncate">{highlightLabel}</span>
                  <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                </button>
              )}

              <div
                className="flex items-center gap-2 text-[13px] text-ink-3"
                aria-label="Escala de consumo: bajo a alto"
              >
                <span>Bajo</span>
                <div
                  className="h-[5px] w-16 rounded-full border border-line"
                  style={{ background: HEAT_GRADIENT_CSS }}
                />
                <span>Alto</span>
              </div>
            </div>
          </header>

          {/* Área principal del diagrama SVG */}
          <div ref={containerRef} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            {!layout || !profiles ? (
              <UnifilarSkeleton />
            ) : (
              <div className="min-h-0 flex-1 overflow-auto overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-volt" tabIndex={0} aria-label="Desplazar el diagrama">
                <svg
                  viewBox={`0 0 ${layout.width} ${layout.height}`}
                  preserveAspectRatio="xMidYMid meet"
                  className="block h-full w-full select-none"
                  style={{ minWidth: layout.width * MIN_DIAGRAM_SCALE, minHeight: layout.height * MIN_DIAGRAM_SCALE }}
                  role="group"
                  aria-label="Instalación eléctrica de la tienda"
                >
                  {/* Columnas por nivel */}
                  <g aria-hidden="true">
                    {layout.columns.map((col, idx) => (
                      <g key={col.level}>
                        {idx % 2 === 1 && (
                          <rect
                            x={col.x - 12}
                            y={12}
                            width={NODE_W + 24 + (col.span - 1) * COL_STEP}
                            height={layout.height - 20}
                            rx={14}
                            fill="rgb(31 41 46 / 0.035)"
                          />
                        )}
                        <text
                          x={col.cx}
                          y={28}
                          textAnchor="middle"
                          fill="var(--color-ink-2)"
                          fontSize={15}
                          fontWeight={500}
                        >
                          {col.label}
                        </text>
                      </g>
                    ))}
                  </g>

                  {/* Conexiones ortogonales con flujo animado proporcional al kW */}
                  <g>
                    {layout.edges.map((edge) => {
                      const childFlowKw = effectiveFlowByNode[edge.to] ?? 0
                      const isActive = childFlowKw > 0.05
                      const ratio = Math.min(1, childFlowKw / kwMax)
                      const strokeColor = heat(ratio)
                      const strokeWidth = isActive ? 1.5 + Math.pow(ratio, 0.7) * 2.5 : 1.3
                      const durationSec = Math.max(0.65, 3.4 - Math.pow(ratio, 0.65) * 2.75)

                      const edgeHighlighted =
                        hasHighlight &&
                        (highlightSet.has(edge.toNode.node.equipmentId) ||
                          highlightSet.has(edge.fromNode.node.equipmentId))
                      const edgeSelected =
                        selectedId === edge.toNode.node.equipmentId ||
                        selectedId === edge.fromNode.node.equipmentId
                      const edgeOpacity = hasHighlight
                        ? edgeHighlighted
                          ? 1
                          : 0.24
                        : isActive
                          ? 0.92
                          : 0.72

                      return (
                        <g key={edge.id} opacity={edgeOpacity}>
                          <path
                            d={edge.path}
                            fill="none"
                            stroke={edgeSelected || edgeHighlighted ? ACCENT : 'var(--color-ink-2)'}
                            strokeOpacity={isActive ? 0.42 : 0.45}
                            strokeWidth={strokeWidth + (edgeSelected ? 1 : 0)}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeDasharray={isActive ? undefined : '4 5'}
                          />

                          {isActive && (
                            <path
                              d={edge.path}
                              fill="none"
                              stroke={edgeHighlighted ? ACCENT : strokeColor}
                              strokeWidth={Math.max(1.1, strokeWidth - 1)}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="unifilar-flow-line"
                              style={{ animationDuration: `${durationSec.toFixed(2)}s` }}
                            />
                          )}
                        </g>
                      )
                    })}
                  </g>

                  {/* Nodos con la lectura adicional en el modo avanzado. */}
                  <g>
                    {layout.nodes.map((ln) => {
                      const { node } = ln
                      const eq: Equipment | undefined = byId[node.equipmentId]
                      const isMeasured = eq ? eq.measured : measuredKwByNode[node.id] !== null
                      const kw = measuredKwByNode[node.id]
                      const isActive = isMeasured && kw !== null && kw > 0.05
                      const ratio = isMeasured && kw !== null ? Math.min(1, kw / kwMax) : 0
                      const heatColor = isActive ? heat(ratio) : 'var(--color-ink-3)'
                      const groupAccent = eq ? GROUP_COLOR[eq.group] : 'var(--color-ink-3)'

                      const isSelected = selectedId === node.equipmentId
                      const isHovered = hoveredId === node.equipmentId
                      const isHighlighted = highlightSet.has(node.equipmentId)
                      const dimmed = hasHighlight && !isHighlighted && !isSelected

                      const borderColor = isSelected || isHighlighted
                        ? ACCENT
                        : isHovered ? 'var(--color-ink-3)' : 'var(--color-line-strong)'

                      const name = plainName(eq, node.label).replace(/^Chiller /, 'Enfriador ')
                      const label = truncateText(plainShort(eq, node.label).replace(/^Chiller /, 'Enfriador '), 19)
                      const reading = advanced && kw != null
                        ? metric === 'cost' && marginalPrice != null
                          ? `${fmtPEN(kw * marginalPrice)}/h`
                          : fmtKw(kw)
                        : null

                      return (
                        <g
                          key={node.id}
                          role="button"
                          tabIndex={0}
                          aria-label={reading ? `${name}, ${reading}` : name}
                          aria-pressed={isSelected}
                          className="unifilar-node-group"
                          onClick={() => select(node.equipmentId)}
                          onKeyDown={(e) => handleNodeKeyDown(node.equipmentId, e)}
                          onMouseEnter={(e) => {
                            hover(node.equipmentId)
                            updateTooltipFromPointer(node.equipmentId, e)
                          }}
                          onMouseMove={(e) => updateTooltipFromPointer(node.equipmentId, e)}
                          onMouseLeave={handleNodeLeave}
                          onFocus={() => handleNodeFocus(node.equipmentId)}
                          onBlur={handleNodeLeave}
                        >
                          {(isSelected || isHighlighted) && (
                            <rect
                              x={ln.x - 2}
                              y={ln.y - 2}
                              width={ln.width + 4}
                              height={ln.height + 4}
                              rx={14}
                              fill="none"
                              stroke={ACCENT}
                              strokeOpacity={isSelected ? 0.55 : 0.7}
                              strokeWidth={isSelected ? 3.2 : 2.6}
                              className={isHighlighted && !isSelected ? 'unifilar-pulse-ring' : undefined}
                            />
                          )}

                          <rect
                            x={ln.x - 4}
                            y={ln.y - 4}
                            width={ln.width + 8}
                            height={ln.height + 8}
                            rx={15}
                            fill="none"
                            stroke={ACCENT}
                            strokeWidth={2}
                            opacity={0}
                            className="unifilar-focus-ring"
                          />

                          <rect
                            x={ln.x}
                            y={ln.y}
                            width={ln.width}
                            height={ln.height}
                            rx={12}
                            fill={dimmed ? 'var(--color-bg)' : 'var(--color-panel-solid)'}
                            stroke={borderColor}
                            strokeWidth={isSelected ? 1.8 : isHovered ? 1.5 : 1.15}
                          />

                          <rect
                            x={ln.x + 1}
                            y={ln.y + 9}
                            width={3}
                            height={ln.height - 18}
                            rx={1.5}
                            fill={isActive ? heatColor : groupAccent}
                            fillOpacity={dimmed ? 0.38 : 1}
                          />

                          <rect
                            x={ln.x + 10}
                            y={ln.y + 11}
                            width={28}
                            height={28}
                            rx={8}
                            fill="rgb(31 41 46 / 0.04)"
                            stroke="var(--color-line)"
                            strokeWidth={0.8}
                          />
                          <EquipmentIcon
                            kind={node.kind}
                            color={isSelected ? ACCENT : dimmed ? 'var(--color-ink-3)' : groupAccent}
                            x={ln.x + 15}
                            y={ln.y + 16}
                          />

                          <text
                            x={ln.x + 45}
                            y={reading ? ln.y + 20 : ln.cy}
                            dominantBaseline={reading ? undefined : 'central'}
                            fill={dimmed ? 'var(--color-ink-2)' : 'var(--color-ink)'}
                            fontSize={15}
                            fontWeight={600}
                          >
                            {label}
                          </text>
                          {reading && (
                            <text x={ln.x + 45} y={ln.y + 40} fill="var(--color-ink-2)" fontSize={15} className="num">
                              {reading}
                            </text>
                          )}

                          {isSelected && (
                            <circle cx={ln.x + ln.width - 9} cy={ln.y + 9} r={3} fill={ACCENT} />
                          )}
                        </g>
                      )
                    })}
                  </g>
                </svg>
              </div>
            )}

            {/* Descripción del equipo al enfocarlo. */}
            <AnimatePresence>
              {tooltip && hoveredEquipment && (
                <motion.div
                  key={tooltip.id}
                  role="tooltip"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: reducedMotion ? 0.05 : 0.14 }}
                  style={{ left: tooltipLeft, top: tooltipTop }}
                  className="pointer-events-none absolute z-30 w-[calc(100%-24px)] max-w-[280px] rounded-[14px] border border-line-strong bg-panel-solid p-3 shadow-[0_6px_18px_rgb(31_41_46_/_0.18)]"
                >
                  <p className="text-[15px] font-semibold text-ink">
                    {plainName(hoveredEquipment).replace(/^Chiller /, 'Enfriador ')}
                  </p>
                  <p className="mt-1.5 text-[14px] leading-snug text-ink-2">
                    {plainDescription(hoveredEquipment).replace(/Chiller /g, 'enfriador ')}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
