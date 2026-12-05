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
import { type AdaptState, adapt, firstLevelWithoutAo, isWeakGpu, newAdaptState, qualityLadder } from './quality'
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

/**
 * Tope de cuadros por segundo del 3D. Con 90 y una tolerancia del 20 % cada pantalla recibe un ritmo parejo:
 * 60/72/75/90 Hz dibujan a cada vsync, 120 Hz a 60 fps, 144 Hz a 72 y 165 Hz a 82 (la mitad de trabajo que sin tope).
 * Un tope más bajo (p. ej. 60) hacía saltar cuadros alternos en 75 y 90 Hz.
 */
const MAX_FPS = 90

/**
 * Bucle de render propio (el Canvas va con `frameloop="never"`):
 *  - limita a MAX_FPS sin romper el ritmo del monitor;
 *  - se detiene del todo (cero CPU/GPU) con la pestaña oculta, en el mapa o cuando el unifilar tapa la escena;
 *  - al reanudar no entrega un delta gigante a los `useFrame` (cámara, flujos, ventiladores).
 */
function FrameDriver({ paused }: { paused: boolean }) {
  const advance = useThree((s) => s.advance)
  const clock = useThree((s) => s.clock)
  useEffect(() => {
    if (paused) return
    // Tolerancia del 20 %: si el vsync cae justo por debajo del intervalo no se salta un cuadro de más.
    const minStep = (1000 / MAX_FPS) * 0.8
    let raf = 0
    let last = 0
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      if (document.hidden) { last = 0; return }
      const gap = now - last
      if (last === 0 || gap > 250) clock.elapsedTime = now / 1000 - 1 / MAX_FPS   // primer cuadro tras una pausa
      else if (gap < minStep) return
      last = now
      advance(now / 1000, true)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [advance, clock, paused])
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

function FpsMeter({ el, info }: { el: RefObject<HTMLDivElement | null>; info: string }) {
  const acc = useRef({ t: 0, n: 0, calls: 0, tris: 0 })
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const get = useThree((s) => s.get)
  useEffect(() => {
    gl.info.autoReset = false
    // Solo con ?stats=1: deja el renderer a mano para perfilar desde la consola (window.__vatio).
    ;(window as unknown as { __vatio?: unknown }).__vatio = { gl, scene, camera, get }
    return () => { gl.info.autoReset = true; delete (window as unknown as { __vatio?: unknown }).__vatio }
  }, [gl, scene, camera, get])
  useFrame(() => gl.info.reset(), -500)
  useFrame((_, dt) => {
    const a = acc.current
    a.t += dt; a.n++
    a.calls = gl.info.render.calls; a.tris = gl.info.render.triangles
    if (a.t > 0.5 && el.current) {
      el.current.textContent = `${Math.round(a.n / a.t)} fps · ${a.calls} draw calls · ${Math.round(a.tris / 1000)}k tris · ${info}`
      a.t = 0; a.n = 0
    }
  }, 5)
  return null
}

/**
 * Calidad adaptativa: baja un peldaño de `qualityLadder` si el tiempo de cuadro se sostiene lento y, a diferencia de antes,
 * vuelve a subir si luego sobra holgura (sin reintentar un nivel que ya demostró no aguantar). Ver `quality.ts`.
 */
function AdaptiveQuality({ level, levels, onLevel }: { level: number; levels: number; onLevel: (n: number) => void }) {
  const state = useRef<AdaptState>(newAdaptState())
  useFrame((_, dt) => {
    if (document.hidden) return
    const next = adapt(state.current, dt, level, levels)
    if (next !== null) onLevel(next)
  })
  return null
}

/**
 * Compila los shaders (≈70 programas) en paralelo apenas se monta la escena, normalmente mientras todavía se ve el mapa:
 * así el primer cuadro al entrar a una tienda no se congela compilando.
 */
function Precompile() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  useEffect(() => {
    const t = setTimeout(() => { gl.compileAsync(scene, camera).catch(() => {}) }, 300)
    return () => clearTimeout(t)
  }, [gl, scene, camera])
  return null
}

const HEADLESS = typeof navigator !== 'undefined' && /HeadlessChrome/i.test(navigator.userAgent)

/** Escena 3D de la tienda: edificio, azotea, patio, flujo de energía, cámara y postproceso. */
export function Scene() {
  const params = useMemo(() => sceneParams(), [])
  const screen = useUI((s) => s.screen)
  const view = useUI((s) => s.view)
  const ladder = useMemo(() => qualityLadder(), [])
  const [autoLevel, setAutoLevel] = useState(0)
  // ?q=0 fuerza el máximo; ?q=1|2 fuerza el mínimo (sin AO, resolución 1×); sin ?q la calidad se adapta sola.
  const level = params.q === null ? autoLevel : params.q === 0 ? 0 : ladder.length - 1
  const quality = ladder[Math.min(level, ladder.length - 1)]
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
          frameloop="never"
          dpr={quality.dpr}
          shadows="percentage"
          flat
          gl={{ antialias: false, powerPreference: 'high-performance', stencil: false, toneMapping: NoToneMapping }}
          camera={{ fov: 32, near: 1, far: 2000, position: [60, 40, 80] }}
          onCreated={({ gl }) => {
            requestAnimationFrame(() => setReady(true))
            if (params.q !== null || HEADLESS) return
            // En GPU integradas se arranca ya sin AO en vez de pasar ~10 s a 20 fps hasta que la medición lo decida;
            // si luego sobra holgura, AdaptiveQuality vuelve a subir.
            const ctx = gl.getContext()
            const ext = ctx.getExtension('WEBGL_debug_renderer_info')
            const name = ext ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''
            if (isWeakGpu(name)) setAutoLevel((l) => Math.max(l, firstLevelWithoutAo(ladder)))
          }}
          onPointerMissed={() => {
            const ui = useUI.getState()
            if (ui.selectedId) ui.select(null)
          }}
        >
          <color attach="background" args={[SCENE_BG]} />
          {!HEADLESS && params.q === null && <AdaptiveQuality level={autoLevel} levels={ladder.length} onLevel={setAutoLevel} />}
          <FrameDriver paused={onMap || idleBehind} />
          <Precompile />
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
          <Effects ao={quality.ao} />
          {params.stats && <FpsMeter el={fps} info={`calidad ${level + 1}/${ladder.length} (dpr ${quality.dpr}${quality.ao ? ' + AO' : ''})`} />}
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
