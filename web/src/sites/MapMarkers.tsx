import { createPortal } from 'react-dom'
import { useMemo, type CSSProperties } from 'react'
import type { SiteLevel } from '@shared/sites'
import { LIMA_ID } from './leaflet'
import { LABEL_HEIGHT, LABEL_WIDTH, LEVEL_SYMBOL, monthlyMoney, placeLabels, siteLabel, sourceLabel, TARGET_SIZE, type Point, type PortfolioSite, type Rect } from './model'
import type { RankingProps } from './PortfolioPanels'

export interface MapGeometry {
  zoom: number
  area: Rect
  points: Map<string, Point>
  obstacles: Rect[]
}

const tetherStyle = ({ x, y }: Point, width: number, height: number): CSSProperties => {
  const endX = x + width / 2
  const endY = y + height / 2
  return { width: Math.hypot(endX, endY), transform: `rotate(${Math.atan2(endY, endX)}rad)` }
}

export function MapMarkers({ anchors, geometry, markerSites, limaSites, clusterLevel, ranking, highlighted, onLima }: {
  anchors: Map<string, HTMLDivElement>
  geometry: MapGeometry
  markerSites: PortfolioSite[]
  limaSites: PortfolioSite[]
  clusterLevel: SiteLevel
  ranking: RankingProps
  highlighted: ReadonlySet<string>
  onLima: (fromKeyboard: boolean) => void
}) {
  const showLima = limaSites.length > 0
  const limaIds = limaSites.map((site) => site.id)
  const visible = useMemo(() => {
    const markerIds = markerSites.map((site) => site.id)
    if (showLima) markerIds.unshift(LIMA_ID)
    return markerIds.flatMap((id) => {
      const point = geometry.points.get(id)
      return point ? [{ id, point }] : []
    })
  }, [geometry, markerSites, showLima])
  const placements = useMemo(
    () => placeLabels(visible.map(({ point }) => point), geometry.area, geometry.obstacles),
    [visible, geometry],
  )

  const clusterTotal = limaSites.reduce((sum, site) => sum + site.figures.avoidableMonthlyPEN, 0)

  return visible.map(({ id }, index) => {
    const host = anchors.get(id)
    const placement = placements[index]
    if (!host) return null
    const cluster = id === LIMA_ID
    const site = markerSites.find((candidate) => candidate.id === id)
    const level = site?.figures.level ?? clusterLevel
    const hovered = cluster ? limaIds.some((limaId) => ranking.highlightedId === limaId) : ranking.highlightedId === id
    const selected = cluster ? limaIds.some((limaId) => ranking.selectedId === limaId) : ranking.selectedId === id
    const emphasized = cluster ? limaIds.some((limaId) => highlighted.has(limaId)) : highlighted.has(id)
    const dimmed = highlighted.size > 0 && !emphasized && !selected && !hovered
    const width = placement?.compact ? TARGET_SIZE : LABEL_WIDTH
    const height = placement?.compact ? TARGET_SIZE : LABEL_HEIGHT

    return createPortal(
      <div className="portfolio-marker" data-level={level} data-dimmed={dimmed || undefined} data-emphasized={emphasized || undefined}>
        <span className="portfolio-marker-point" aria-hidden="true" />
        {placement && (
          <>
            <span className="portfolio-marker-tether" style={tetherStyle(placement.offset, width, height)} aria-hidden="true" />
            <button
              type="button"
              className="portfolio-marker-button"
              data-site-id={id}
              data-cluster={cluster || undefined}
              data-compact={placement.compact || undefined}
              data-highlighted={hovered || undefined}
              data-selected={selected || undefined}
              style={{ left: placement.offset.x, top: placement.offset.y, width, height }}
              aria-label={site ? siteLabel(site, ranking.pilotReady) : `Lima, ${limaSites.length} tiendas, se pueden evitar ${monthlyMoney(clusterTotal)}. Incluye cifras de demostración. Acercar.`}
              aria-expanded={site ? ranking.detailId === id : undefined}
              aria-controls={ranking.detailId === id ? 'portfolio-site-detail' : undefined}
              onPointerEnter={(event) => { if (site && event.pointerType !== 'touch') ranking.onHover(id) }}
              onPointerLeave={() => { if (site) ranking.onHover(null) }}
              onFocus={() => { if (site) ranking.onFocus(id) }}
              onBlur={() => { if (site) ranking.onFocus(null) }}
              onClick={(event) => {
                if (site) ranking.onSelect(id, event)
                else onLima(event.detail === 0)
              }}
            >
              <span className="portfolio-marker-symbol" aria-hidden="true">{LEVEL_SYMBOL[level]}</span>
              <strong>{monthlyMoney(site?.figures.avoidableMonthlyPEN ?? clusterTotal)}</strong>
              <span className="portfolio-marker-name">{site?.short ?? `Lima · ${limaSites.length} tiendas`}</span>
              <span className="portfolio-marker-source">{site ? sourceLabel(site, ranking.pilotReady) : 'Cifras de demostración'}</span>
            </button>
          </>
        )}
      </div>,
      host,
      id,
    )
  })
}
