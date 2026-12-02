import { ChevronDown, MoveUpRight, X } from 'lucide-react'
import { useId, useState, type MouseEvent, type RefObject } from 'react'
import type { Portfolio, SiteIssue } from '@shared/sites'
import { LEVEL_LABEL, LEVEL_SYMBOL, fmtPEN, monthlyMoney, siteLabel, sourceLabel, type PortfolioSite } from './model'

export type SiteInteraction = (id: string | null) => void
export type SelectStore = (id: string, event: MouseEvent<HTMLButtonElement>) => void

export interface RankingProps {
  siteList: PortfolioSite[]
  selectedId: string | null
  detailId: string | null
  highlightedId: string | null
  pilotReady: boolean
  onSelect: SelectStore
  onHover: SiteInteraction
  onFocus: SiteInteraction
}

const Level = ({ level }: { level: PortfolioSite['figures']['level'] }) => (
  <span className="portfolio-level" data-level={level}>
    <span aria-hidden="true">{LEVEL_SYMBOL[level]}</span> {LEVEL_LABEL[level]}
  </span>
)

export function PortfolioPanels({ figures, ranking, expanded, setExpanded, pilotStatus }: {
  figures: Portfolio
  ranking: RankingProps
  expanded: boolean
  setExpanded: (expanded: boolean, fromKeyboard: boolean) => void
  pilotStatus: string
}) {
  const rankingId = useId()

  return (
    <aside className="portfolio-sidebar hud-panel" aria-label="Resumen de las tiendas">
      <section className="portfolio-summary" aria-labelledby="portfolio-title">
        <h1 id="portfolio-title" tabIndex={-1}>Mis tiendas</h1>
        <dl className="portfolio-totals">
          <div className="portfolio-total">
            <dt>Tiendas</dt>
            <dd>{figures.sites.length}</dd>
          </div>
          <div className="portfolio-total">
            <dt>Gastan al mes en luz</dt>
            <dd>{fmtPEN(figures.totalMonthlyBillPEN)}</dd>
          </div>
          <div className="portfolio-total portfolio-total-saving">
            <dt>Se puede evitar al mes</dt>
            <dd>{fmtPEN(figures.totalAvoidableMonthlyPEN)}</dd>
          </div>
        </dl>
        <p className="portfolio-note"><strong>Cifras de demostración.</strong> Solo la tienda piloto usa datos de muestra reales. Montos sin IGV.</p>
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
                <span className="portfolio-rank" aria-hidden="true">{index + 1}</span>
                <span className="portfolio-ranking-place">
                  <strong>{site.short}</strong>
                  <span>{site.place}</span>
                  <span>{sourceLabel(site, ranking.pilotReady)}</span>
                </span>
                <span className="portfolio-ranking-value">
                  <strong>{monthlyMoney(site.figures.avoidableMonthlyPEN)}</strong>
                  <Level level={site.figures.level} />
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>
    </aside>
  )
}

function Issue({ issue }: { issue: SiteIssue }) {
  return (
    <div className="portfolio-issue">
      <span>{issue.title}</span>
      <strong>{fmtPEN(issue.savingsAnnualPEN)} al año</strong>
    </div>
  )
}

export function SiteDetail({ site, pilotReady, opening, dialogRef, onClose, onOpen }: {
  site: PortfolioSite
  pilotReady: boolean
  opening: boolean
  dialogRef: RefObject<HTMLElement | null>
  onClose: (fromKeyboard: boolean) => void
  onOpen: SelectStore
}) {
  const titleId = useId()
  const locationId = useId()
  const [more, setMore] = useState(false)
  const orderedIssues = site.figures.issues.slice(0, 3)

  return (
    <section
      className="portfolio-detail hud-panel"
      ref={dialogRef}
      id="portfolio-site-detail"
      role="dialog"
      aria-labelledby={titleId}
      aria-describedby={locationId}
      tabIndex={-1}
    >
      <header className="portfolio-detail-header">
        <div>
          <h2 id={titleId}>{site.name}</h2>
          <p id={locationId}>{site.place}{site.connected ? ' · Ubicación referencial' : ''}</p>
        </div>
        <button className="portfolio-icon-button" type="button" aria-label="Cerrar tarjeta" onClick={(event) => onClose(event.detail === 0)}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="portfolio-detail-meta">
        <span className="portfolio-source">{sourceLabel(site, pilotReady)}</span>
        <Level level={site.figures.level} />
      </div>
      <p className="portfolio-detail-saving">
        Podrías dejar de perder
        <strong>{fmtPEN(site.figures.avoidableMonthlyPEN)} al mes</strong>
      </p>
      {orderedIssues.length > 0 && (
        <div className="portfolio-issues">
          {orderedIssues.slice(0, 2).map((issue) => <Issue key={issue.title} issue={issue} />)}
          {orderedIssues.length === 3 && (
            <>
              <button
                type="button"
                className="portfolio-show-more"
                aria-expanded={more}
                onClick={() => setMore(!more)}
              >
                {more ? 'Ocultar el último problema' : 'Ver otro problema'} <ChevronDown size={16} aria-hidden="true" />
              </button>
              {more && <Issue issue={orderedIssues[2]} />}
            </>
          )}
        </div>
      )}
      <button
        type="button"
        className="portfolio-detail-cta"
        aria-disabled={opening || undefined}
        onClick={(event) => { if (!opening) onOpen(site.id, event) }}
      >
        <span>{opening ? 'Abriendo la tienda…' : 'Ver recomendaciones de esta tienda'}</span>
        <MoveUpRight size={17} aria-hidden="true" />
      </button>
    </section>
  )
}
