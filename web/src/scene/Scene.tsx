import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { NoToneMapping } from 'three'
import { useUI } from '../store'
import { ATTENTION_CSS, AttentionLayer, AttentionTracker } from './AttentionLayer'
import { Building } from './Building'
import { CameraRig } from './CameraRig'
import { Effects } from './Effects'
import { Flows } from './Flows'
import { LABEL_CSS, LabelLayer, LabelTracker } from './Labels'
import { Sim } from './live'
import { SCENE_BG } from './palette'
import { type SceneParams, sceneParams } from './params'
import { RoofEquipment } from './RoofEquipment'
import { World } from './World'
import { Yard } from './Yard'

/** Aplica los parámetros de querystring (?hour, ?select, …) una sola vez al montar. */
function applyParams(p: SceneParams) {
  const ui = useUI.getState()
  if (p.hour !== null) ui.setHour(p.hour)
  if (p.metric) ui.setMetric(p.metric)
  if (p.day) ui.setDayType(p.day)
  if (p.view) ui.setView(p.view)
  if (p.hl.length) ui.highlight(p.hl)
  if (p.select) ui.select(p.select)
  if (p.hover) ui.hover(p.hover)
}

/** Pausa el render (cero CPU/GPU) cuando la pestaña está oculta o cuando el unifilar tapa la escena. */
function FrameGuard({ paused }: { paused: boolean }) {
  const setFrameloop = useThree((s) => s.setFrameloop)
  useEffect(() => {
    const on = () => setFrameloop(document.hidden || paused ? 'never' : 'always')
    document.addEventListener('visibilitychange', on)
    on()
    return () => document.removeEventListener('visibilitychange', on)
  }, [setFrameloop, paused])
  return null
}

/** Respaldo del ResizeObserver de R3F: si el contenedor cambia de tamaño y el canvas no lo notó (p. ej. capturas headless), lo reajusta. */
function SizeGuard({ target }: { target: RefObject<HTMLDivElement | null> }) {
  const setSize = useThree((s) => s.setSize)
  const get = useThree((s) => s.get)
  const sync = () => {
    const el = target.current
    if (!el) return
    const w = el.clientWidth, h = el.clientHeight
    const cur = get().size
    if (w > 0 && h > 0 && (Math.abs(w - cur.width) > 1 || Math.abs(h - cur.height) > 1)) setSize(w, h)
  }
  useEffect(() => {
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useFrame(() => sync(), -200)
  return null
}

function FpsMeter({ el }: { el: RefObject<HTMLDivElement | null> }) {
  const acc = useRef({ t: 0, n: 0, calls: 0, tris: 0 })
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    gl.info.autoReset = false
    return () => { gl.info.autoReset = true }
  }, [gl])
  useFrame(() => gl.info.reset(), -500)
  useFrame((_, dt) => {
    const a = acc.current
    a.t += dt; a.n++
    a.calls = gl.info.render.calls; a.tris = gl.info.render.triangles
    if (a.t > 0.5 && el.current) {
      el.current.textContent = `${Math.round(a.n / a.t)} fps · ${a.calls} draw calls · ${Math.round(a.tris / 1000)}k tris`
      a.t = 0; a.n = 0
    }
  }, 5)
  return null
}

/** Baja la calidad por pasos si los FPS sostenidos son bajos (portátiles con GPU integrada). */
function AutoQuality({ onLevel }: { onLevel: (n: number) => void }) {
  const a = useRef({ warm: 0, t: 0, n: 0, level: 0 })
  useFrame((_, dt) => {
    const s = a.current
    if (document.hidden || dt > 0.5) return
    s.warm += dt
    if (s.warm < 6) return                      // deja pasar la compilación de shaders y la intro
    s.t += dt; s.n++
    if (s.t >= 3) {
      const fps = s.n / s.t
      s.t = 0; s.n = 0
      if (fps < 38 && s.level < 2) { s.level++; onLevel(s.level) }
    }
  })
  return null
}

const HEADLESS = typeof navigator !== 'undefined' && /HeadlessChrome/i.test(navigator.userAgent)

/** Escena 3D de la tienda: edificio, azotea, patio, flujo de energía, cámara y postproceso. */
export function Scene() {
  const params = useMemo(() => sceneParams(), [])
  const screen = useUI((s) => s.screen)
  const view = useUI((s) => s.view)
  const [autoQ, setAutoQ] = useState(0)
  const quality = params.q ?? autoQ
  const dpr: [number, number] = quality >= 1 ? [1, 1] : [1, 1.75]
  const [ready, setReady] = useState(false)
  const fps = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => { applyParams(params) }, [params])

  const onMap = screen === 'map'
  const blurred = view === 'unifilar'
  // con el unifilar tapando la escena (tras la transición de desenfoque) se detiene el render
  const [idleBehind, setIdleBehind] = useState(false)
  useEffect(() => {
    if (!blurred) { setIdleBehind(false); return }
    const t = setTimeout(() => setIdleBehind(true), 900)
    return () => clearTimeout(t)
  }, [blurred])
  return (
    <div style={{ position: 'absolute', inset: 0, isolation: 'isolate', zIndex: 0, background: 'var(--color-bg)' }}>
      <style>{LABEL_CSS}</style>
      <style>{ATTENTION_CSS}</style>
      {!params.hud && <style>{'.hud-root{display:none !important}'}</style>}
      <div
        ref={box}
        style={{
          position: 'absolute', inset: 0,
          filter: blurred ? 'blur(14px) saturate(0.65)' : 'none',
          transform: blurred ? 'scale(1.04)' : 'none',
          transition: 'filter .6s ease, transform .6s ease',
          pointerEvents: blurred || onMap ? 'none' : 'auto',
        }}
      >
        <Canvas
          frameloop={onMap ? 'never' : 'always'}
          dpr={dpr}
          shadows="percentage"
          flat
          gl={{ antialias: false, powerPreference: 'high-performance', stencil: false, toneMapping: NoToneMapping }}
          camera={{ fov: 32, near: 1, far: 2000, position: [60, 40, 80] }}
          onCreated={() => requestAnimationFrame(() => setReady(true))}
          onPointerMissed={() => {
            const ui = useUI.getState()
            if (ui.selectedId) ui.select(null)
          }}
        >
          <color attach="background" args={[SCENE_BG]} />
          {!HEADLESS && params.q === null && <AutoQuality onLevel={setAutoQ} />}
          <FrameGuard paused={onMap || idleBehind} />
          <SizeGuard target={box} />
          <Sim />
          <CameraRig params={params} />
          <World />
          <Building />
          <RoofEquipment />
          <Yard />
          <Flows />
          <LabelTracker />
          <AttentionTracker />
          <Effects quality={quality} />
          {params.stats && <FpsMeter el={fps} />}
        </Canvas>
      </div>
      {params.stats && (
        <div ref={fps} style={{ position: 'absolute', right: 12, bottom: 12, font: '13px var(--font-sans)', color: 'var(--color-ink-2)', pointerEvents: 'none', zIndex: 5 }} />
      )}
      <LabelLayer />
      <AttentionLayer />
      {/* velo de carga */}
      <div
        aria-hidden
        style={{
          position: 'absolute', inset: 0, background: 'var(--color-bg)', pointerEvents: 'none',
          opacity: ready ? 0 : 1, transition: 'opacity .9s ease .15s',
        }}
      />
    </div>
  )
}
