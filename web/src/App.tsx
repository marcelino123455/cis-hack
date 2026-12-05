import { Suspense, lazy, useEffect, useState } from 'react'
import { useDataset } from './data/useDataset'
import { useUI } from './store'
import { Hud } from './ui/Hud'

// El mapa de tiendas (inicio) se carga aparte: trae su propia librería de mapas y no hace falta para entrar directo a una tienda.
const PortfolioMap = lazy(() => import('./sites/PortfolioMap'))
// El 3D (three, drei, postproceso: ~1,3 MB) también va en su propio chunk: la primera pantalla es el mapa y no lo necesita.
const Scene = lazy(() => import('./scene/Scene').then((m) => ({ default: m.Scene })))

/** `true` cuando el navegador queda libre tras pintar la primera pantalla: es el momento de calentar el 3D sin estorbar al mapa. */
function useIdle(timeoutMs = 4000) {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    const go = () => setIdle(true)
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(go, { timeout: timeoutMs })
      return () => cancelIdleCallback(id)
    }
    const t = setTimeout(go, 1500)
    return () => clearTimeout(t)
  }, [timeoutMs])
  return idle
}

export default function App() {
  const load = useDataset((s) => s.load)
  useEffect(() => { void load() }, [load])
  // Con `?site=` (o al entrar a una tienda) el 3D se monta ya; si no, se descarga y monta en reposo tras el mapa, de modo
  // que al abrir una tienda ya está listo (la escena sigue en pausa mientras se ve el mapa).
  const inSite = useUI((s) => s.screen === 'site')
  const idle = useIdle()
  return (
    <div className="relative h-full w-full overflow-hidden bg-bg">
      {(inSite || idle) && <Suspense fallback={null}><Scene /></Suspense>}
      {/* El mapa se queda montado en su propia capa aislada (z-10) bajo el HUD (z-30):
          así la barra superior, el chat y la voz flotan siempre encima, incluso sobre los controles de Leaflet. */}
      <div className="pointer-events-none absolute inset-0 z-10 isolate">
        <Suspense fallback={null}><PortfolioMap /></Suspense>
      </div>
      <Hud />
    </div>
  )
}
