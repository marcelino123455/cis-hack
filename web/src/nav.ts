/**
 * Navegación entre las dos «lentes» del producto: el edificio (/) y el tablero (/bi).
 * Las dos comparten el MISMO contexto —mes, equipo, hora y tipo de día— y lo llevan en la URL, así que pasar de una a otra
 * no pierde lo que la persona estaba mirando (y el enlace se puede compartir).
 *
 *   Edificio → Tablero:  /bi?month=2026-07&equipment=chiller-1
 *   Tablero  → Edificio: /?month=2026-07&select=chiller-1&hour=19&intro=0&welcome=0
 */
import { isMonthKey } from '@shared/months'
import { siteById } from '@shared/sites'

export interface NavContext {
  /** Tienda (id de `shared/sites.ts`); sin ella se asume la tienda piloto. */
  siteId?: string | null
  month?: string | null
  /** Equipo en foco (id del catálogo). */
  equipmentId?: string | null
  /** Hora del reloj (0–24); solo hacia el edificio. */
  hour?: number | null
  dayType?: 'weekday' | 'weekend' | null
  /** Hallazgo abierto; solo hacia el edificio. */
  findingId?: string | null
  /** Varios equipos para comparar; solo hacia el tablero. */
  equipmentIds?: string[]
}

/** /bi con el contexto en la URL. */
export function hrefToBi(c: NavContext = {}): string {
  const q = new URLSearchParams()
  if (siteById(c.siteId)) q.set('site', c.siteId!)
  if (isMonthKey(c.month)) q.set('month', c.month)
  const ids = c.equipmentIds?.length ? c.equipmentIds : c.equipmentId ? [c.equipmentId] : []
  if (ids.length) q.set('equipment', ids.join(','))
  if (c.dayType) q.set('day', c.dayType)
  const s = q.toString()
  return s ? `/bi?${s}` : '/bi'
}

/** El edificio con el contexto en la URL. Sin intro cinematográfica ni bienvenida: la persona ya estaba dentro. */
export function hrefToBuilding(c: NavContext = {}): string {
  const q = new URLSearchParams()
  // `site=` hace que el edificio abra directo la tienda (sin pasar por el mapa).
  q.set('site', siteById(c.siteId) ? c.siteId! : 'centro-civico')
  if (isMonthKey(c.month)) q.set('month', c.month)
  const id = c.equipmentId ?? c.equipmentIds?.[0]
  if (id) q.set('select', id)
  if (c.findingId) q.set('finding', c.findingId)
  if (c.hour !== undefined && c.hour !== null && Number.isFinite(c.hour)) q.set('hour', String(Math.round(c.hour * 10) / 10))
  if (c.dayType) q.set('day', c.dayType)
  q.set('intro', '0')
  q.set('welcome', '0')
  return `/?${q.toString()}`
}

/** Contexto que traen la URL de /bi o de /: mes, equipos y tipo de día. */
export function readNavContext(search = window.location.search): NavContext {
  const q = new URLSearchParams(search)
  const month = q.get('month')
  const eq = q.get('equipment') ?? q.get('select')
  const day = q.get('day')
  const site = q.get('site')
  return {
    siteId: siteById(site) ? site : null,
    month: isMonthKey(month) ? month : null,
    equipmentIds: eq ? eq.split(',').filter(Boolean) : [],
    equipmentId: eq ? eq.split(',')[0] : null,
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
