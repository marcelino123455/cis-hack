import { useCallback, useMemo, useRef, useState } from 'react'
import type { JSX, KeyboardEvent, MouseEvent } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { X } from 'lucide-react'
import type { Equipment, EquipmentGroup, Profiles, Topology } from '@shared/types'
import { useUI } from '../../store'
import type { DayType } from '../../store'
import { useDataset } from '../../data/useDataset'
import { GROUP_COLOR, HEAT_STOPS, fmtHour, fmtKw, fmtNum, heat } from '../../theme'
import { EquipmentIcon } from './icons'
import { useHud } from '../hud/layout'
import { COL_STEP, computeUnifilarLayout } from './layout'
import './unifilar.css'

const GROUP_LABEL: Record<EquipmentGroup, string> = {
  supply: 'Suministro',
  hvac: 'Aire acondicionado',
  lighting: 'Iluminación',
  emergency: 'Emergencia',
}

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

function computeGlobalKwMax(profiles: Profiles | undefined): number {
  if (!profiles) return 100
  let maxVal = 0
  for (const key of Object.keys(profiles)) {
    const p = profiles[key]
    for (const v of p.weekday) {
      if (v > maxVal) maxVal = v
    }
    for (const v of p.weekend) {
      if (v > maxVal) maxVal = v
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
 * únicamente para animar las líneas de acometida (nunca se muestra como lectura
 * medida en la tarjeta del equipo).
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
        <g stroke="rgba(255,255,255,0.1)" strokeWidth="2" fill="none" strokeDasharray="6 6">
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
            fill="rgba(255,255,255,0.05)"
            stroke="rgba(255,255,255,0.1)"
            className="unifilar-skeleton-pulse"
          />
        ))}
      </svg>
      <p className="text-[12.5px] text-ink-3">Cargando el diagrama unifilar de la tienda…</p>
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
  const hoveredId = useUI((s) => s.hoveredId)
  const highlightIds = useUI((s) => s.highlightIds)
  const highlightLabel = useUI((s) => s.highlightLabel)
  const select = useUI((s) => s.select)
  const hover = useUI((s) => s.hover)
  const clearHighlight = useUI((s) => s.clearHighlight)

  const topology = useDataset((s) => s.topology)
  const profiles = useDataset((s) => s.profiles)
  const byId = useDataset((s) => s.byId)
  const summary = useDataset((s) => s.summary)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const [tooltip, setTooltip] = useState<TooltipAnchor | null>(null)

  const layout = useMemo(
    () => (topology ? computeUnifilarLayout(topology) : null),
    [topology],
  )

  const kwMax = useMemo(() => computeGlobalKwMax(profiles), [profiles])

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
  const marginalPrice = summary?.money.marginalPricePerKwhPEN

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
  const hoveredKw =
    tooltip && hoveredEquipment?.measured
      ? sampleProfileKw(profiles, tooltip.id, dayType, hour)
      : null

  const tooltipLeft = tooltip
    ? tooltip.viaKeyboard
      ? 16
      : Math.max(12, Math.min(tooltip.x + 16, tooltip.containerWidth - 296))
    : 16
  const tooltipTop = tooltip
    ? tooltip.viaKeyboard
      ? Math.max(56, tooltip.containerHeight - 148)
      : tooltip.y > tooltip.containerHeight - 160
        ? Math.max(56, tooltip.y - 140)
        : tooltip.y + 16
    : 56

  return (
    <AnimatePresence>
      {view === 'unifilar' && (
        <motion.section
          key="vatio-unifilar-view"
          aria-label="Diagrama unifilar de la instalación eléctrica"
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.985 }}
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.985 }}
          transition={{ duration: reducedMotion ? 0.14 : 0.24, ease: [0.22, 1, 0.36, 1] as const }}
          className="unifilar-stage glass pointer-events-auto z-20 flex flex-col overflow-hidden"
          // El plano es ancho: usa todo el espacio libre y cede solo lo que ocupan los paneles abiertos.
          style={{ left: leftOpen ? 392 : 72, right: chatOpen ? 452 : selectedId ? 412 : 16 }}
        >
          {/* Línea sutil superior */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-volt/35 to-transparent"
          />

          {/* Barra de título + leyenda de calor */}
          <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-volt shadow-[0_0_8px_rgba(200,243,60,0.7)]"
              />
              <h2 className="truncate text-[13px] font-medium tracking-[-0.01em] text-ink">
                Diagrama unifilar{' '}
                <span className="font-normal text-ink-3">· lo que Vatio leyó del plano</span>
              </h2>
              <span className="num hidden rounded-full border border-line bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-ink-2 sm:inline-flex">
                {fmtHour(hour)} · {dayType === 'weekday' ? 'Lun–Vie' : 'Sáb–Dom'}
              </span>
            </div>

            <div className="flex items-center gap-3">
              {highlightLabel && hasHighlight && (
                <button
                  type="button"
                  onClick={clearHighlight}
                  title="Quitar resaltado"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-volt/40 bg-volt/12 px-2.5 py-0.5 text-[11px] font-medium text-volt transition-colors hover:bg-volt/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt"
                >
                  <span className="max-w-[160px] truncate">{highlightLabel}</span>
                  <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                </button>
              )}

              {/* Leyenda mínima: rampa de calor */}
              <div
                className="flex items-center gap-2 text-[11px] text-ink-3"
                aria-label="Escala de consumo eléctrico"
              >
                <span className="num font-mono">0 kW</span>
                <div
                  className="h-2 w-20 rounded-full border border-white/10"
                  style={{ background: HEAT_GRADIENT_CSS }}
                />
                <span className="num font-mono text-ink-2">{fmtKw(kwMax)}</span>
                <span className="hidden items-center gap-1 border-l border-line pl-2.5 text-ink-3 md:inline-flex">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full border border-white/25 bg-white/10"
                  />
                  <span>sin medidor</span>
                </span>
              </div>
            </div>
          </header>

          {/* Área principal del diagrama SVG */}
          <div ref={containerRef} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            {!layout || !profiles ? (
              <UnifilarSkeleton />
            ) : (
              <svg
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                preserveAspectRatio="xMidYMid meet"
                className="h-full w-full select-none p-2 sm:p-3"
                role="img"
                aria-label="Esquema unifilar interactivo con consumo en tiempo real"
              >
                <defs>
                  <filter id="vatio-volt-glow" x="-30%" y="-30%" width="160%" height="160%">
                    <feGaussianBlur stdDeviation="4" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                  <linearGradient id="vatio-node-bg" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#121927" stopOpacity="0.92" />
                    <stop offset="100%" stopColor="#0a0f18" stopOpacity="0.95" />
                  </linearGradient>
                </defs>

                {/* Guías sutiles y rótulos de columnas por nivel */}
                <g aria-hidden="true">
                  {layout.columns.map((col, idx) => (
                    <g key={col.level}>
                      {idx % 2 === 1 && (
                        <rect
                          x={col.x - 16}
                          y={14}
                          width={184 + (col.span - 1) * COL_STEP}
                          height={layout.height - 24}
                          rx={14}
                          fill="rgba(255,255,255,0.015)"
                        />
                      )}
                      <text
                        x={col.cx}
                        y={28}
                        textAnchor="middle"
                        fill="#6c7889"
                        fontSize={10.5}
                        fontWeight={500}
                        letterSpacing="0.08em"
                        style={{ textTransform: 'uppercase' }}
                      >
                        {col.label}
                      </text>
                    </g>
                  ))}
                </g>

                {/* Conexiones ortogonales con flujo animado proporcional al kW del hijo */}
                <g>
                  {layout.edges.map((edge) => {
                    const childFlowKw = effectiveFlowByNode[edge.to] ?? 0
                    const isActive = childFlowKw > 0.05
                    const ratio = Math.min(1, childFlowKw / kwMax)
                    const strokeColor = isActive ? heat(ratio) : 'rgba(154,166,184,0.24)'
                    const strokeWidth = isActive ? 1.5 + Math.pow(ratio, 0.7) * 2.6 : 1.35
                    // Mayor consumo → animación más rápida (3.4 s en cargas bajas → 0.65 s en cargas altas)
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
                        : 0.32

                    return (
                      <g key={edge.id} opacity={edgeOpacity}>
                        {/* Base estática del cable */}
                        <path
                          d={edge.path}
                          fill="none"
                          stroke={
                            edgeSelected || edgeHighlighted
                              ? 'rgba(200,243,60,0.45)'
                              : isActive
                                ? strokeColor
                                : 'rgba(154,166,184,0.35)'
                          }
                          strokeOpacity={isActive ? 0.26 : 0.4}
                          strokeWidth={strokeWidth + (edgeSelected ? 1 : 0)}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeDasharray={isActive ? undefined : '4 5'}
                        />

                        {/* Pulso de flujo animado para líneas con carga activa */}
                        {isActive && (
                          <path
                            d={edge.path}
                            fill="none"
                            stroke={edgeHighlighted ? '#c8f33c' : strokeColor}
                            strokeWidth={strokeWidth}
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

                {/* Nodos del unifilar */}
                <g>
                  {layout.nodes.map((ln) => {
                    const { node } = ln
                    const eq: Equipment | undefined = byId[node.equipmentId]
                    const isMeasured = eq ? eq.measured : measuredKwByNode[node.id] !== null
                    const kw = measuredKwByNode[node.id]
                    const isActive = isMeasured && kw !== null && kw > 0.05
                    const ratio = isMeasured && kw !== null ? Math.min(1, kw / kwMax) : 0
                    const heatColor = isActive ? heat(ratio) : '#6c7889'
                    const groupAccent = eq ? (GROUP_COLOR[eq.group] ?? '#9aa6b8') : '#9aa6b8'

                    const isSelected = selectedId === node.equipmentId
                    const isHovered = hoveredId === node.equipmentId
                    const isHighlighted = highlightSet.has(node.equipmentId)
                    const dimmed = hasHighlight && !isHighlighted && !isSelected

                    const borderColor = isSelected
                      ? '#c8f33c'
                      : isHighlighted
                        ? '#c8f33c'
                        : isActive
                          ? heatColor
                          : isHovered
                            ? 'rgba(255,255,255,0.28)'
                            : 'rgba(255,255,255,0.11)'

                    const shortName = truncateText(eq?.short ?? node.label, 16)
                    const hourlyCost =
                      metric === 'cost' && isMeasured && kw !== null && marginalPrice !== undefined
                        ? kw * marginalPrice
                        : null

                    return (
                      <g
                        key={node.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`${eq?.name ?? node.label}: ${
                          isMeasured && kw !== null ? fmtKw(kw) : 'sin medidor'
                        }`}
                        aria-pressed={isSelected}
                        opacity={dimmed ? 0.42 : 1}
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
                        {/* Halo sutil de calor o resaltado */}
                        {(isActive || isSelected || isHighlighted) && (
                          <rect
                            x={ln.x - 2}
                            y={ln.y - 2}
                            width={ln.width + 4}
                            height={ln.height + 4}
                            rx={14}
                            fill="none"
                            stroke={isSelected || isHighlighted ? '#c8f33c' : heatColor}
                            strokeOpacity={isSelected ? 0.55 : isHighlighted ? 0.7 : 0.24}
                            strokeWidth={isSelected ? 3.5 : 3}
                            filter={isSelected || isHighlighted ? 'url(#vatio-volt-glow)' : undefined}
                            className={isHighlighted && !isSelected ? 'unifilar-pulse-ring' : undefined}
                          />
                        )}

                        {/* Anillo de foco accesible por teclado */}
                        <rect
                          x={ln.x - 4}
                          y={ln.y - 4}
                          width={ln.width + 8}
                          height={ln.height + 8}
                          rx={15}
                          fill="none"
                          stroke="#c8f33c"
                          strokeWidth={2}
                          opacity={0}
                          className="unifilar-focus-ring"
                        />

                        {/* Tarjeta principal estilo glass */}
                        <rect
                          x={ln.x}
                          y={ln.y}
                          width={ln.width}
                          height={ln.height}
                          rx={12}
                          fill="url(#vatio-node-bg)"
                          stroke={borderColor}
                          strokeWidth={isSelected ? 1.8 : isHovered ? 1.5 : 1.15}
                        />

                        {/* Barra lateral de acento (calor si mide, color de grupo si no) */}
                        <rect
                          x={ln.x + 1}
                          y={ln.y + 10}
                          width={3}
                          height={ln.height - 20}
                          rx={1.5}
                          fill={isActive ? heatColor : groupAccent}
                          fillOpacity={isActive ? 0.95 : 0.35}
                        />

                        {/* Contenedor del icono */}
                        <rect
                          x={ln.x + 11}
                          y={ln.y + 12}
                          width={30}
                          height={30}
                          rx={8}
                          fill="rgba(255,255,255,0.045)"
                          stroke="rgba(255,255,255,0.07)"
                          strokeWidth={0.8}
                        />
                        <EquipmentIcon
                          kind={node.kind}
                          color={isSelected ? '#c8f33c' : isActive ? heatColor : groupAccent}
                          x={ln.x + 17}
                          y={ln.y + 18}
                        />

                        {/* Nombre corto del equipo */}
                        <text
                          x={ln.x + 48}
                          y={ln.y + 23}
                          fill="#eef2f7"
                          fontSize={11.5}
                          fontWeight={550}
                          letterSpacing="-0.01em"
                        >
                          {shortName}
                        </text>

                        {/* Lectura actual en kW (o 'sin medidor' en gris) */}
                        {isMeasured && kw !== null ? (
                          <text
                            x={ln.x + 48}
                            y={ln.y + 41}
                            fill={isActive ? '#eef2f7' : '#6c7889'}
                            fontSize={12}
                            fontWeight={600}
                            fontFamily="Geist Mono Variable, ui-monospace, monospace"
                          >
                            {fmtKw(kw)}
                            {hourlyCost !== null && isActive && (
                              <tspan fill="#c8f33c" fontSize={10} fontWeight={500}>
                                {` · S/${fmtNum(hourlyCost, hourlyCost < 10 ? 1 : 0)}/h`}
                              </tspan>
                            )}
                          </text>
                        ) : (
                          <text
                            x={ln.x + 48}
                            y={ln.y + 40}
                            fill="#6c7889"
                            fontSize={10.5}
                            fontWeight={450}
                          >
                            sin medidor
                          </text>
                        )}

                        {/* Punto de estado seleccionado */}
                        {isSelected && (
                          <circle cx={ln.x + ln.width - 10} cy={ln.y + 10} r={3} fill="#c8f33c" />
                        )}
                      </g>
                    )
                  })}
                </g>
              </svg>
            )}

            {/* Tooltip flotante con descripción del catálogo al pasar el cursor */}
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
                  className="glass pointer-events-none absolute z-30 w-[280px] rounded-[14px] border border-line-strong bg-panel-solid/95 p-3 shadow-2xl"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] font-semibold text-ink">
                        {hoveredEquipment.name}
                      </p>
                      <span className="mt-0.5 inline-flex items-center gap-1.5 text-[11px] text-ink-3">
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: GROUP_COLOR[hoveredEquipment.group] ?? '#9aa6b8',
                          }}
                        />
                        {GROUP_LABEL[hoveredEquipment.group]}
                        {hoveredEquipment.ratedKva
                          ? ` · ${fmtNum(hoveredEquipment.ratedKva)} kVA`
                          : hoveredEquipment.ratedKw
                            ? ` · ${fmtNum(hoveredEquipment.ratedKw)} kW nom.`
                            : ''}
                      </span>
                    </div>
                    <span className="num shrink-0 rounded-md border border-line bg-white/[0.05] px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-ink">
                      {hoveredEquipment.measured && hoveredKw !== null
                        ? fmtKw(hoveredKw)
                        : 'sin medidor'}
                    </span>
                  </div>
                  <p className="mt-2 text-[12px] leading-[1.45] text-ink-2">
                    {hoveredEquipment.description}
                  </p>
                  <p className="mt-2 text-[10.5px] text-ink-3">Clic para ver el detalle del equipo</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
