/** Gráfico del tablero dentro de una respuesta del chat, con «Añadir a mi tablero».
 *  Guarda en la misma lista que usa /bi («Mi tablero», localStorage `vatio-bi-tablero`). */
import { useState } from 'react'
import { BarChart3, Check, LayoutDashboard, LineChart, Pencil, Plus } from 'lucide-react'
import type { BiChart as Chart, BiChartResponse } from '@shared/bi'
import { BiChart } from '../../bi/BiChart'
import '../../bi/bi.css'
import { Disclosure } from '../hud/kit'
import { measuredCostCopy } from '@shared/chartCopy'
import { ChartEditorModal } from './ChartEditorModal'

const STORE_KEY = 'vatio-bi-tablero'
type Saved = BiChartResponse & { key: string }

function readSaved(): Saved[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]')
    return Array.isArray(value) ? (value as Saved[]) : []
  } catch { return [] }
}

/** Mismo gráfico = mismo título, spec y etiquetas (evita duplicados en «Mi tablero»). */
const sameChart = (a: Chart, b: Chart) =>
  a.spec.title === b.spec.title && JSON.stringify(a.spec) === JSON.stringify(b.spec) && a.labels.join('|') === b.labels.join('|')

export function ChatChart({ chart: original }: { chart: Chart }) {
  const base = measuredCostCopy(original)
  // Mismo dato, otra forma: la persona elige líneas o barras (el ranking por equipo no cambia).
  const [kind, setKind] = useState(base.kind)
  const chart = kind === base.kind ? base : { ...base, kind }
  const canSwitch = base.spec.groupBy !== 'equipment'
  const [saved, setSaved] = useState(() => readSaved().some((s) => sameChart(s.chart, chart)))
  const [error, setError] = useState(false)
  const [editing, setEditing] = useState<{ key: string; item: BiChartResponse } | null>(null)

  /** Guarda en «Mi tablero» (sin duplicar) y devuelve su clave. */
  const save = (): string | null => {
    try {
      const list = readSaved()
      let item = list.find((s) => sameChart(s.chart, chart))
      if (!item) {
        item = { chart, source: 'ia', key: crypto.randomUUID() }
        list.push(item)
        localStorage.setItem(STORE_KEY, JSON.stringify(list))
      }
      setSaved(true)
      return item.key
    } catch { setError(true); return null }
  }
  const add = () => { save() }
  /** Editar = guardarlo en «Mi tablero» y abrir el analizador en un modal. */
  const edit = () => {
    const key = save()
    const item = key ? readSaved().find((s) => s.key === key) : undefined
    if (key) setEditing({ key, item: item ?? { chart, source: 'ia' } })
  }

  return (
    <figure className="mt-1 rounded-[14px] border border-line bg-panel-solid p-3 shadow-[var(--shadow-card)]" aria-label={chart.spec.title}>
      <div className="mb-2 flex items-start justify-between gap-2">
        <figcaption className="text-[14px] font-semibold leading-snug text-ink">{chart.spec.title}</figcaption>
        {canSwitch && (
          <div className="flex shrink-0 rounded-[10px] border border-line bg-ink/[0.05] p-0.5" role="group" aria-label="Tipo de gráfico">
            {([['line', 'Líneas', LineChart], ['bar', 'Barras', BarChart3]] as const).map(([k, label, Icon]) => (
              <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k} title={label}
                className={`inline-flex h-8 items-center gap-1 rounded-[8px] px-2.5 text-[13px] font-medium transition-colors duration-150 ${kind === k ? 'bg-panel-solid text-ink shadow-[0_1px_2px_rgb(31_41_46/0.10)]' : 'text-ink-2 hover:text-ink'}`}>
                <Icon size={14} aria-hidden="true" /> {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <BiChart chart={chart} height={190} />
      {chart.spec.metric === 'pen' && !chart.fixed && (
        <div className="mt-2">
          <Disclosure label="Ver más detalle"><p>{chart.note}</p></Disclosure>
        </div>
      )}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        {saved ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-2" role="status">
            <Check size={14} className="text-volt" aria-hidden="true" /> En tu tablero
          </span>
        ) : (
          <button type="button" onClick={add}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-line bg-panel-solid px-3 text-[13px] font-medium text-ink transition-colors duration-150 hover:border-line-strong hover:bg-bg">
            <Plus size={14} aria-hidden="true" /> Añadir a mi tablero
          </button>
        )}
        <span className="flex flex-wrap items-center gap-3">
        
          <button type="button" onClick={edit}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-line bg-panel-solid px-3 text-[13px] font-medium text-ink transition-colors duration-150 hover:border-line-strong hover:bg-bg">
            <Pencil size={14} aria-hidden="true" /> Editar
          </button>

        <a href="/bi#tablero" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-volt-dim underline-offset-2 transition-colors duration-150 hover:text-ink hover:underline">
          <LayoutDashboard size={14} aria-hidden="true" /> Ver mi tablero
        </a>
        </span>
      </div>
      {error && <p className="mt-1.5 text-[13px] text-warn">No se pudo guardar en este navegador.</p>}
      {editing && <ChartEditorModal initial={editing.item} storeKey={editing.key} onClose={() => setEditing(null)} />}
    </figure>
  )
}
