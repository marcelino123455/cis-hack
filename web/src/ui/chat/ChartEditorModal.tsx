/** Modal para editar un gráfico del chat con el mismo Analizador de /bi.
 *  Cada cambio se guarda solo en «Mi tablero» (misma clave), sin salir del chat. */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import type { BiChartResponse } from '@shared/bi'
import type { Equipment } from '@shared/types'
import { api } from '../../data/api'
import { biApi } from '../../bi/api'
import { Analyzer } from '../../bi/Analyzer'
import { readNavContext } from '../../nav'
import { measuredCostCopy } from '@shared/chartCopy'

const STORE_KEY = 'vatio-bi-tablero'

function store(item: BiChartResponse, key: string) {
  try {
    const list: (BiChartResponse & { key: string })[] = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]')
    const next = { ...item, chart: measuredCostCopy(item.chart), key }
    const index = list.findIndex((s) => s.key === key)
    if (index >= 0) list[index] = next; else list.push(next)
    localStorage.setItem(STORE_KEY, JSON.stringify(list))
  } catch { /* Sin almacenamiento. */ }
}

export function ChartEditorModal({ initial, storeKey, onClose }: { initial: BiChartResponse; storeKey: string; onClose: () => void }) {
  const [value, setValue] = useState<BiChartResponse>(initial)
  const [equipment, setEquipment] = useState<Equipment[]>([])
  const [ia, setIa] = useState<boolean>()
  const [revision, setRevision] = useState(0)
  const activeRevision = useRef(0)
  const context = readNavContext()
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    let active = true
    void api.catalog().then((c) => { if (active) setEquipment(c.equipment.filter((e) => e.measured && e.kind !== 'transfer')) }).catch(() => {})
    void biApi.health().then((h) => { if (active) setIa(h.ia) })
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    window.addEventListener('keydown', onKey)
    return () => { active = false; window.removeEventListener('keydown', onKey) }
  }, [])

  const accept = (result: BiChartResponse, version: number) => {
    if (version !== activeRevision.current) return false
    setValue(result)
    store(result, storeKey) // guardado automático en «Mi tablero»
    return true
  }
  const reset = () => { setRevision(++activeRevision.current); setValue(initial); store(initial, storeKey) }

  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-ink/40 p-4" role="dialog" aria-modal="true" aria-label="Editar gráfico"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="flex max-h-[92vh] w-full max-w-[1200px] flex-col overflow-hidden rounded-2xl bg-[#F5F6F9] shadow-2xl">
        <header className="flex items-center justify-between border-b border-line px-5 py-3">
          <div>
            <h2 className="text-[16px] font-medium text-ink">Editar gráfico</h2>
            <p className="text-[13px] text-ink-2">Los cambios se guardan solos en «Mi tablero».</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-lg p-2 text-ink-2 hover:bg-ink/5 hover:text-ink">
            <X size={18} />
          </button>
        </header>
        <div className="bi-workspace min-h-0 flex-1 overflow-auto p-4">
          <Analyzer value={value} onValue={accept} editingSaved revision={revision}
            loading={false} loadError="" context={context}
            onSave={() => store(value, storeKey)} onNew={reset}
            startMessage="Este es el gráfico tal como salió en el chat. Pídeme cambios; siempre puedes volver a esta versión."
            equipment={equipment} ia={ia} />
        </div>
      </div>
    </div>,
    document.body,
  )
}
