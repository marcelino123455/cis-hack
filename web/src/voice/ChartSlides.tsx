/** Gráficos que Vatio muestra mientras habla, como diapositivas: cada gráfico nuevo pasa al frente
 *  cuando Vatio empieza a explicarlo; la persona puede volver a los anteriores con las flechas. */
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { ChatChart } from '../ui/chat/ChatChart'
import { useVoice } from './voiceStore'

export function ChartSlides() {
  const active = useVoice((s) => s.active)
  const charts = useVoice((s) => s.charts)
  const index = useVoice((s) => s.chartIndex)
  const set = useVoice((s) => s.set)
  if (!active || !charts.length) return null
  const i = Math.min(index, charts.length - 1)
  const go = (next: number) => set({ chartIndex: Math.max(0, Math.min(charts.length - 1, next)) })

  return (
    <section className="vatio-card-surface pointer-events-auto absolute top-4 right-4 z-30 max-h-[calc(100%-32px)] w-[min(420px,calc(100vw-32px))] overflow-y-auto p-2.5" aria-label="Gráficos de la respuesta" aria-roledescription="carrusel">
      <div className="mb-1 flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => go(i - 1)} disabled={i === 0} aria-label="Gráfico anterior"
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-2 hover:bg-ink/5 hover:text-ink disabled:opacity-30">
            <ChevronLeft size={18} />
          </button>
          <span className="num min-w-[42px] text-center text-[13px] text-ink-2" aria-live="polite">{i + 1} de {charts.length}</span>
          <button type="button" onClick={() => go(i + 1)} disabled={i === charts.length - 1} aria-label="Gráfico siguiente"
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-2 hover:bg-ink/5 hover:text-ink disabled:opacity-30">
            <ChevronRight size={18} />
          </button>
        </div>
        <button type="button" onClick={() => set({ charts: [], chartIndex: 0 })} aria-label="Cerrar gráficos"
          className="grid h-8 w-8 place-items-center rounded-lg text-ink-2 hover:bg-ink/5 hover:text-ink">
          <X size={16} />
        </button>
      </div>
      <ChatChart key={charts[i].spec.title} chart={charts[i]} />
    </section>
  )
}
