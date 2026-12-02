import L from 'leaflet'
import { SITES, type Site } from '@shared/sites'
import { LIMA_POINT, type Point, type Rect } from './model'

/**
 * Mapa base. CARTO ya pide una clave de API (sin ella devuelve una imagen de «clave requerida»), así que:
 *  - sin clave (lo normal): mosaicos estándar de OpenStreetMap, que no piden clave, oscurecidos con un filtro CSS (`.is-osm-tiles`);
 *  - con `VITE_CARTO_BASEMAP_KEY`: mosaicos oscuros de CARTO.
 * En ambos casos se mantiene la atribución a OpenStreetMap. Es uso ligero de demostración (política de uso de tile.openstreetmap.org).
 */
const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const CARTO_URL = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
const CARTO_ATTRIBUTION = `${OSM_ATTRIBUTION}, &copy; <a href="https://carto.com/attribution/">CARTO</a>`
const TILE_PROBES = ['6/18/34', '11/585/1093']

export interface PortfolioViewport {
  map: L.Map
  anchors: Map<string, HTMLDivElement>
  measure: () => void
}

export const LIMA_ID = 'lima'
export const FIT_PADDING: L.PointTuple = [26, 28]

async function hasBasemap(key: string, signal: AbortSignal) {
  const tiles = await Promise.all(TILE_PROBES.map(async (coordinates) => {
    const url = new URL(key ? `https://a.basemaps.cartocdn.com/dark_all/${coordinates}.png` : `https://tile.openstreetmap.org/${coordinates}.png`)
    if (key) url.searchParams.set('key', key)
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error('El mapa base no está disponible')
    return new Uint8Array(await response.arrayBuffer())
  }))
  // CARTO puede devolver la misma imagen de «clave requerida» con código 200 para cualquier ubicación.
  const [first, second] = tiles
  return first.length !== second.length || first.some((byte, index) => byte !== second[index])
}

export function createViewport(element: HTMLDivElement, onTilesUnavailable: (unavailable: boolean) => void) {
  const map = L.map(element, {
    zoomControl: false,
    keyboard: false,
    zoomSnap: 0.25,
    minZoom: 4,
    maxZoom: 19,
    zoomAnimation: false,
    fadeAnimation: false,
    inertia: false,
    trackResize: false,
  })
  const key = (import.meta.env.VITE_CARTO_BASEMAP_KEY as string | undefined)?.trim() ?? ''
  map.attributionControl.setPrefix(false).addAttribution(key ? CARTO_ATTRIBUTION : OSM_ATTRIBUTION)
  element.classList.toggle('is-osm-tiles', !key)
  const tiles = key
    ? L.tileLayer(`${CARTO_URL}?key=${encodeURIComponent(key)}`, { subdomains: 'abc', maxNativeZoom: 19, noWrap: true })
    : L.tileLayer(OSM_URL, { maxNativeZoom: 19, noWrap: true })
  const lifetime = new AbortController()
  let tileError = false
  let tileDeadline = 0
  const onOffline = () => {
    onTilesUnavailable(true)
    tiles.remove()
  }
  const onOnline = async () => {
    const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(4000)])
    try {
      if (await hasBasemap(key, signal) && !lifetime.signal.aborted && navigator.onLine) {
        tiles.addTo(map)
      } else if (!lifetime.signal.aborted) onOffline()
    } catch {
      if (!lifetime.signal.aborted) onOffline()
    }
  }
  tiles.on('loading', () => {
    tileError = false
    window.clearTimeout(tileDeadline)
    tileDeadline = window.setTimeout(() => onTilesUnavailable(true), 4000)
  })
  tiles.on('tileerror', () => {
    tileError = true
    onTilesUnavailable(true)
  })
  tiles.on('load', () => {
    window.clearTimeout(tileDeadline)
    onTilesUnavailable(tileError)
  })
  window.addEventListener('offline', onOffline)
  window.addEventListener('online', onOnline)
  if (navigator.onLine) void onOnline()
  else onOffline()

  const anchors = new Map<string, HTMLDivElement>()
  for (const site of [...SITES, { ...LIMA_POINT, id: LIMA_ID }]) {
    const host = document.createElement('div')
    anchors.set(site.id, host)
    const icon = L.divIcon({ html: host, className: 'portfolio-map-anchor', iconSize: [0, 0], iconAnchor: [0, 0] })
    L.marker([site.lat, site.lng], { icon, keyboard: false, interactive: false }).addTo(map)
  }
  return {
    map,
    anchors,
    release: () => {
      lifetime.abort()
      window.clearTimeout(tileDeadline)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
      map.remove()
    },
  }
}

export function siteBounds(sites: Pick<Site, 'lat' | 'lng'>[]) {
  return L.latLngBounds(sites.map(({ lat, lng }) => L.latLng(lat, lng)))
}

export function fitSites(map: L.Map, sites: Pick<Site, 'lat' | 'lng'>[]) {
  if (sites.length === 0) return
  map.fitBounds(siteBounds(sites), { padding: FIT_PADDING, maxZoom: 16, animate: false })
}

export function labelArea(map: L.Map): Rect {
  const { x, y } = map.getSize()
  return { x: 12, y: 12, width: Math.max(0, x - 24), height: Math.max(0, y - 39) }
}

export function pointInMap(point: Point, map: L.Map) {
  const { x, y } = map.getSize()
  return point.x >= 0 && point.x <= x && point.y >= 0 && point.y <= y
}

/** Calcula el fin del vuelo una vez, también si Leaflet no emite moveend. */
export function flyToSite(map: L.Map, center: L.LatLng, zoom: number, animate: boolean, onArrival: () => void) {
  map.stop()
  if (!animate || (map.getZoom() === zoom && map.getCenter().equals(center, 0.00003))) {
    map.setView(center, zoom, { animate: false })
    onArrival()
    return () => {}
  }

  let active = true
  const removeListeners = () => {
    active = false
    map.off('moveend', arrive)
    window.clearTimeout(deadline)
  }
  const arrive = () => {
    if (Math.abs(map.getZoom() - zoom) > 0.001 || !map.getCenter().equals(center, 0.00003)) return
    removeListeners()
    onArrival()
  }
  const deadline = window.setTimeout(() => {
    removeListeners()
    map.setView(center, zoom, { animate: false })
    onArrival()
  }, 3000)
  map.on('moveend', arrive)
  map.flyTo(center, zoom, { duration: 1.6, easeLinearity: 0.24 })
  return () => {
    if (!active) return
    removeListeners()
    map.stop()
  }
}
