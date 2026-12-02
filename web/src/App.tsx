import { useEffect } from 'react'
import { useDataset } from './data/useDataset'
import { Scene } from './scene/Scene'
import { Hud } from './ui/Hud'

export default function App() {
  const load = useDataset((s) => s.load)
  useEffect(() => { void load() }, [load])
  return (
    <div className="relative h-full w-full overflow-hidden bg-bg">
      <Scene />
      <Hud />
    </div>
  )
}
