import { ChevronDown, MoveUpRight, X } from 'lucide-react'
import { useId, type MouseEvent, type RefObject } from 'react'
import type { Portfolio } from '@shared/sites'
import { fmtPEN, monthlyMoney, siteLabel, sourceLabel, type PilotSource, type PortfolioSite } from './model'

export type SiteInteraction = (id: string | null) => void
export type SelectStore = (id: string, event: MouseEvent<HTMLButtonElement>) => void

export interface RankingProps {
  siteList: PortfolioSite[]
  selectedId: string | null
  detailId: string | null
  highlightedId: string | null
  pilotReady: PilotSource
  onSelect: SelectStore
  onHover: SiteInteraction
  onFocus: SiteInteraction
}

export function PortfolioPanels({ figures, ranking, expanded, setExpanded, pilotStatus, onRetry }: {
  figures: Portfolio
  ranking: RankingProps
  expanded: boolean
  setExpanded: (expanded: boolean, fromKeyboard: boolean) => void
  pilotStatus: string
  onRetry?: () => void
}) {
  const rankingId = useId()
  const demonstrations = figures.sites.filter((site) => site.figures.illustrative).length
  const connected = figures.sites.length - demonstrations
  const composition = ranking.pilotReady && connected > 0
    ? `${connected} con datos ${ranking.pilotReady === 'processed' ? 'reales' : 'de muestra'} · ${demonstrations} de demostración · sin IGV`
    : 'Cifras de demostración · sin IGV'

  return (
    <aside className="portfolio-sidebar hud-panel" aria-label="Resumen de las tiendas">
      <section className="portfolio-summary" aria-labelledby="portfolio-title">
        <h1 id="portfolio-title" tabIndex={-1}>Mis tiendas</h1>
        <p className="portfolio-saving">
          <strong>{fmtPEN(figures.totalAvoidableMonthlyPEN)}</strong>
          <span>Pérdida evitable al mes</span>
        </p>
        <p className="portfolio-note">
          {composition}
          {onRetry && <> · <button type="button" className="hud-pressable min-h-11 underline" onClick={onRetry} aria-label="Reintentar cargar los datos de Centro Cívico">Reintentar</button></>}
        </p>
        <span className="portfolio-sr" role="status">{pilotStatus}</span>
      </section>

      <section className="portfolio-ranking" aria-label="Dónde se pierde más" data-expanded={expanded || undefined}>
        <h2 className="portfolio-ranking-title">
          <span>Dónde se pierde más</span>
          <button
            type="button"
            className="portfolio-sheet-toggle"
            aria-controls={rankingId}
            aria-expanded={expanded}
            onClick={(event) => setExpanded(!expanded, event.detail === 0)}
          >
            Dónde se pierde más <ChevronDown size={17} aria-hidden="true" />
          </button>
        </h2>
        <ol className="portfolio-ranking-list" id={rankingId}>
          {ranking.siteList.map((site, index) => (
            <li key={site.id}>
              <button
                type="button"
                className="portfolio-ranking-row"
                data-site-id={site.id}
                data-highlighted={ranking.highlightedId === site.id || undefined}
                aria-label={`${index + 1}. ${siteLabel(site, ranking.pilotReady)}`}
                aria-pressed={ranking.selectedId === site.id}
                aria-expanded={ranking.detailId === site.id}
                aria-controls={ranking.detailId === site.id ? 'portfolio-site-detail' : undefined}
                onPointerEnter={(event) => { if (event.pointerType !== 'touch') ranking.onHover(site.id) }}
                onPointerLeave={() => ranking.onHover(null)}
                onFocus={() => ranking.onFocus(site.id)}
                onBlur={() => ranking.onFocus(null)}
                onClick={(event) => ranking.onSelect(site.id, event)}
              >
                <span>{site.short}</span>
                <strong>{monthlyMoney(site.figures.avoidableMonthlyPEN)}</strong>
              </button>
            </li>
          ))}
        </ol>
      </section>
    </aside>
  )
}

export function SiteDetail({ site, pilotReady, opening, dialogRef, onClose, onOpen }: {
  site: PortfolioSite
  pilotReady: PilotSource
  opening: boolean
  dialogRef: RefObject<HTMLElement | null>
  onClose: (fromKeyboard: boolean) => void
  onOpen: SelectStore
}) {
  const titleId = useId()
  const sourceId = useId()

  return (
    <section
      className="portfolio-detail hud-panel"
      ref={dialogRef}
      id="portfolio-site-detail"
      role="dialog"
      aria-labelledby={titleId}
      aria-describedby={sourceId}
      tabIndex={-1}
    >
      <header className="portfolio-detail-header">
        <h2 id={titleId}>{site.name}</h2>
        <button className="portfolio-icon-button" type="button" aria-label="Cerrar tarjeta" onClick={(event) => onClose(event.detail === 0)}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <p className="portfolio-saving">
        <strong>{fmtPEN(site.figures.avoidableMonthlyPEN)}</strong>
        <span>Pérdida evitable al mes</span>
      </p>
      <p id={sourceId} className="portfolio-note">{sourceLabel(site, pilotReady)}{site.connected ? ' · Ubicación referencial' : ''}</p>
      <button
        type="button"
        className="portfolio-detail-cta"
        aria-disabled={opening || undefined}
        onClick={(event) => { if (!opening) onOpen(site.id, event) }}
      >
        <span>{opening ? 'Abriendo la tienda…' : 'Ver recomendaciones'}</span>
        <MoveUpRight size={17} aria-hidden="true" />
      </button>
    </section>
  )
}
