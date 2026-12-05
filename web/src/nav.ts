/**
 * El edificio, el diagrama y el tablero comparten tienda, mes y equipo por URL.
 *
 *   Edificio → Tablero:  /bi?month=2026-07&equipment=chiller-1
 *   Tablero  → Edificio: /?month=2026-07&select=chiller-1&hour=19&intro=0&welcome=0
 */
import { isMonthKey } from '@shared/months'
import { PILOT_SITE_ID, siteById } from '@shared/sites'

export type Lens = 'building' | 'unifilar' | 'bi'

export interface NavContext {
  /** Tienda (id de `shared/sites.ts`); sin ella se asume la tienda piloto. */
  siteId?: string | null
  month?: string | null
  /** Equipo en foco (id del catálogo). */
  equipmentId?: string | null
  /** Hora del reloj (0–24). */
  hour?: number | null
  dayType?: 'weekday' | 'weekend' | null
  /** Hallazgo abierto; solo hacia el edificio. */
  findingId?: string | null
  /** Varios equipos para comparar; solo hacia el tablero. */
  equipmentIds?: string[]
}

function contextParams(c: NavContext): URLSearchParams {
  const q = new URLSearchParams()
  if (isMonthKey(c.month)) q.set('month', c.month)
  if (c.hour != null && Number.isFinite(c.hour)) q.set('hour', String(Math.round(c.hour * 10) / 10))
  if (c.dayType) q.set('day', c.dayType)
  return q
}

/** /bi con el contexto en la URL. */
export function hrefToBi(c: NavContext = {}): string {
  const q = contextParams(c)
  if (siteById(c.siteId)) q.set('site', c.siteId!)
  const ids = c.equipmentIds?.length ? c.equipmentIds : c.equipmentId ? [c.equipmentId] : []
  if (ids.length) q.set('equipment', ids.join(','))
  const s = q.toString()
  return s ? `/bi?${s}` : '/bi'
}

/** El edificio con el contexto en la URL. Sin intro cinematográfica ni bienvenida: la persona ya estaba dentro. */
export function hrefToBuilding(c: NavContext = {}, destination: {
  view?: Exclude<Lens, 'bi'>
  assistant?: 'chat' | 'voice'
} = {}): string {
  const q = contextParams(c)
  const site = siteById(c.siteId ?? readNavContext().siteId)
  // `site=` hace que el edificio abra directo la tienda (sin pasar por el mapa).
  q.set('site', site?.id ?? PILOT_SITE_ID)
  const id = c.equipmentId ?? c.equipmentIds?.[0]
  if (id) q.set('select', id)
  if (c.findingId) q.set('finding', c.findingId)
  if (destination.view === 'unifilar') q.set('view', destination.view)
  if (destination.assistant) q.set(destination.assistant, '1')
  q.set('intro', '0')
  q.set('welcome', '0')
  return `/?${q.toString()}`
}

/** Mantiene el contexto de retorno sin convertir la URL del mapa en un enlace directo al 3D. */
export function hrefToPortfolio(c: NavContext): string {
  const q = contextParams(c)
  if (siteById(c.siteId)) q.set('returnSite', c.siteId!)
  if (c.equipmentId) q.set('equipment', c.equipmentId)
  return q.size ? `/?${q.toString()}` : '/'
}

let portfolioReturn: Pick<NavContext, 'siteId' | 'equipmentId'> | undefined

export function rememberPortfolioReturn(context: Pick<NavContext, 'siteId' | 'equipmentId'>) {
  portfolioReturn = context
}

/** Recupera el equipo solo al volver a la misma sede en la primera entrada desde el mapa. */
export function takePortfolioEquipment(siteId: string): string | null {
  const url = new URL(window.location.href)
  const context = portfolioReturn ?? {
    siteId: url.searchParams.get('returnSite'),
    equipmentId: url.searchParams.get('equipment'),
  }
  portfolioReturn = undefined
  if (url.searchParams.has('returnSite')) {
    url.searchParams.delete('returnSite')
    url.searchParams.delete('equipment')
    window.history.replaceState(null, '', url)
  }
  return context.siteId === siteId ? context.equipmentId ?? null : null
}

/** Contexto que traen la URL de /bi o de /: mes, equipos y tipo de día. */
export function readNavContext(search = typeof window === 'undefined' ? '' : window.location.search): NavContext {
  const q = new URLSearchParams(search)
  const month = q.get('month')
  const eq = q.get('equipment') ?? q.get('select')
  const day = q.get('day')
  const site = q.get('site')
  const hour = q.has('hour') ? Number(q.get('hour')) : NaN
  return {
    siteId: siteById(site) ? site : null,
    month: isMonthKey(month) ? month : null,
    equipmentIds: eq ? eq.split(',').filter(Boolean) : [],
    equipmentId: eq ? eq.split(',')[0] : null,
    hour: Number.isFinite(hour) ? hour : null,
    dayType: day === 'weekday' || day === 'weekend' ? day : null,
  }
}

/** Reescribe ?month= en la URL actual sin recargar ni apilar historial (para que «Atrás» y compartir funcionen). */
export function writeMonthToUrl(month: string | null) {
  const u = new URL(window.location.href)
  if (month) u.searchParams.set('month', month)
  else u.searchParams.delete('month')
  window.history.replaceState(null, '', u)
}
