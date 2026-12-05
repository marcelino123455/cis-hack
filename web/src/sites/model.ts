import type { Portfolio, Site, SiteLevel } from '@shared/sites'
import { fmtPEN as fmtPENBase } from '../theme'

/** `S/ 12 345` con espacio duro normal: la fuente sans no dibuja el espacio fino (U+202F) que usa `theme.fmtPEN` y los miles se pegaban. */
export const fmtPEN = (n: number, compact = false) => fmtPENBase(n, compact).replace(/\u202f/g, '\u00a0')

export type PortfolioSite = Portfolio['sites'][number]

export const LEVEL_LABEL: Record<SiteLevel, string> = { alto: 'Alto', medio: 'Medio', bajo: 'Bajo' }
export const LEVEL_SYMBOL: Record<SiteLevel, string> = { alto: '▲', medio: '●', bajo: '▼' }

export const LIMA_POINT = { lat: -12.05624, lng: -77.037751 }
export const LIMA_ZOOM = 11
export const SITE_ZOOM = 16

export function inLima(site: Pick<Site, 'lat' | 'lng'>) {
  const radians = Math.PI / 180
  const deltaLat = (site.lat - LIMA_POINT.lat) * radians
  const deltaLng = (site.lng - LIMA_POINT.lng) * radians
  const latFactor = Math.cos(site.lat * radians) * Math.cos(LIMA_POINT.lat * radians)
  const a = Math.sin(deltaLat / 2) ** 2 + latFactor * Math.sin(deltaLng / 2) ** 2
  return 6371 * 2 * Math.asin(Math.sqrt(a)) <= 25
}

export function rankedSites(portfolio: Portfolio): PortfolioSite[] {
  const sitesById = new Map(portfolio.sites.map((site) => [site.id, site]))
  return portfolio.ranking.flatMap((id) => sitesById.get(id) ?? [])
}

export const monthlyMoney = (amount: number) => `${fmtPEN(amount)}/mes`

/** De dónde salen las cifras conectadas de la tienda piloto: los datos reales del reto, la muestra anonimizada o nada aún. */
export type PilotSource = 'processed' | 'sample' | null

export function sourceLabel(site: PortfolioSite, pilotReady: PilotSource) {
  if (!(site.connected && pilotReady && !site.figures.illustrative)) return 'Cifras de demostración'
  return pilotReady === 'processed' ? 'Datos reales' : 'Datos de muestra'
}

export function siteLabel(site: PortfolioSite, pilotReady: PilotSource) {
  return `${site.name}, puedes evitar ${fmtPEN(site.figures.avoidableMonthlyPEN)} al mes, nivel ${site.figures.level}. ${sourceLabel(site, pilotReady)}.`
}

export interface Point {
  x: number
  y: number
}

export interface Rect extends Point {
  width: number
  height: number
}

export interface LabelPlacement {
  offset: Point
  compact: boolean
}

export const LABEL_WIDTH = 168
export const LABEL_HEIGHT = 50
export const TARGET_SIZE = 44
const SEPARATION = 6

function intersects(a: Rect, b: Rect, gap: number) {
  return a.x < b.x + b.width + gap && a.x + a.width + gap > b.x
    && a.y < b.y + b.height + gap && a.y + a.height + gap > b.y
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

/** Deja cada punto en su ubicación. Desplaza su rótulo cercano si coincide con otro. */
export function placeLabels(points: Point[], area: Rect, obstacles: Rect[] = []): (LabelPlacement | null)[] {
  const occupied = [...obstacles]
  const pins = points.map(({ x, y }) => ({ x: x - 1, y: y - 1, width: 2, height: 2 }))

  const place = (point: Point, width: number, height: number) => {
    if (width > area.width || height > area.height) return null
    const maxX = area.x + area.width - width
    const maxY = area.y + area.height - height
    const blocked = [...occupied, ...pins]
    const nearest = (candidates: Rect[]) => {
      let best: Rect | null = null
      let distance = Infinity
      for (const rect of candidates) {
        const candidateDistance = Math.hypot(rect.x + width / 2 - point.x, rect.y + height / 2 - point.y)
        if (candidateDistance < distance && blocked.every((other) => !intersects(rect, other, SEPARATION))) {
          best = rect
          distance = candidateDistance
        }
      }
      return best
    }

    const candidates: Rect[] = []
    // Se prueban posiciones cercanas primero. La línea une el rótulo con su punto cuando se desplaza.
    for (const dy of [-1, 1, 0, -2, 2, -3, 3]) {
      for (const dx of [0, 1, -1, 2, -2, 3, -3]) {
        const centerX = point.x + dx * (width / 2 + 12)
        const centerY = point.y + dy * (height / 2 + 10)
        candidates.push({
          x: clamp(centerX - width / 2, area.x, maxX),
          y: clamp(centerY - height / 2, area.y, maxY),
          width,
          height,
        })
      }
    }
    const nearby = nearest(candidates)
    if (nearby) return nearby

    // En pantallas estrechas se aprovechan también los huecos exactos entre rótulos y controles.
    const xs = new Set([area.x, maxX, ...blocked.flatMap((r) => [r.x - width - SEPARATION, r.x + r.width + SEPARATION])])
    const ys = new Set([area.y, maxY, ...blocked.flatMap((r) => [r.y - height - SEPARATION, r.y + r.height + SEPARATION])])
    const slots: Rect[] = []
    for (const x of xs) {
      if (x < area.x || x > maxX) continue
      for (const y of ys) {
        if (y >= area.y && y <= maxY) slots.push({ x, y, width, height })
      }
    }
    return nearest(slots)
  }

  return points.map((point) => {
    const full = place(point, LABEL_WIDTH, LABEL_HEIGHT)
    const rect = full ?? place(point, TARGET_SIZE, TARGET_SIZE)
    if (!rect) return null
    occupied.push(rect)
    return { offset: { x: rect.x - point.x, y: rect.y - point.y }, compact: !full }
  })
}

export type MapFocus = { siteId: string; enter: boolean; nonce: number }
