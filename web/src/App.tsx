import { Suspense, lazy, useEffect } from 'react'
import { useDataset } from './data/useDataset'
import { Scene } from './scene/Scene'
import { Hud } from './ui/Hud'

// El mapa de tiendas (inicio) se carga aparte: trae su propia librería de mapas y no hace falta para entrar directo a una tienda.
const PortfolioMap = lazy(() => import('./sites/PortfolioMap'))

export default function App() {
  const load = useDataset((s) => s.load)
  useEffect(() => { void load() }, [load])
  return (
    <div className="relative h-full w-full overflow-hidden bg-bg">
      <Scene />
      {/* El mapa se queda montado en su propia capa aislada (z-10) bajo el HUD (z-30):
          así la barra superior, el chat y la voz flotan siempre encima, incluso sobre los controles de Leaflet. */}
      <div className="pointer-events-none absolute inset-0 z-10 isolate">
        <Suspense fallback={null}><PortfolioMap /></Suspense>
      </div>
      <Hud />
    </div>
  )
}
