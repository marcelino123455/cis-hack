import { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { type ElementRef, useEffect, useRef } from 'react'
import { Vector3 } from 'three'
import { useDataset } from '../data/useDataset'
import { useUI } from '../store'
import { useHud } from '../ui/hud/layout'
import { INTRO_FROM, PARTS, type Pose, ZONES } from './layout'
import { env } from './live'
import type { SceneParams } from './params'
import { angleLerp, clamp01, damp, easeInOutCubic, easeOutCubic, lerp } from './palette'

const DEG = Math.PI / 180

interface Flight { from: Pose; to: Pose; t: number; dur: number; kind: 'fly' | 'intro' }

/** Pose de cámara (target + esféricas en grados) → posición mundial. */
function place(p: Pose, out: Vector3) {
  const az = p.az * DEG, el = p.el * DEG
  return out.set(
    p.target[0] + p.dist * Math.sin(az) * Math.cos(el),
    p.target[1] + p.dist * Math.sin(el),
    p.target[2] + p.dist * Math.cos(az) * Math.cos(el),
  )
}

/** Las poses están pensadas para 16:10; en pantallas menos anchas se aleja un poco para que quepa todo. */
const fit = (aspect: number) => Math.min(1.45, Math.max(1, 1.6 / aspect))

/** Pose a la que volar para un id de equipo o zona; null si no existe. */
export function poseFor(target: string): Pose | null {
  const z = ZONES[target]
  if (z) return z
  const spec = PARTS[target]
  if (!spec) return null
  const size = Math.hypot(spec.s[0], spec.s[1], spec.s[2])
  return {
    target: [spec.c[0], spec.c[1] + (target === 'grid' ? 1.5 : 0), spec.c[2]],
    az: spec.cam?.az ?? 32,
    el: spec.cam?.el ?? 26,
    dist: spec.cam?.dist ?? Math.min(48, Math.max(18, size * 3 + 8)),
  }
}

const MIN = new Vector3(-95, 0, -85)
const MAX = new Vector3(110, 38, 90)
const tmpV = new Vector3()

export function CameraRig({ params }: { params: SceneParams }) {
  const controls = useRef<ElementRef<typeof OrbitControls>>(null)
  const { camera, size, gl } = useThree()
  const flight = useRef<Flight | null>(null)
  const lastInput = useRef(performance.now())
  const home = useRef<Pose | null>(null)          // vista previa a enfocar un equipo (para volver al deseleccionar)
  const shift = useRef({ x: 0.0, y: -0.02 })
  const lastShift = useRef({ w: -1, h: -1, x: NaN, y: NaN })
  const started = useRef(false)
  const introPlayed = useRef(false)
  const aspect = useRef(1.6)
  aspect.current = size.width / size.height
  const fitted = (p: Pose | null): Pose | null => (p ? { ...p, dist: p.dist * fit(aspect.current) } : null)
  const introTarget = useRef<Pose | null>(null)
  const gate = useRef(0)

  // pose inicial (cam=…, ?az/el/dist) o la vista general
  const startPose = (): Pose => {
    let p = (params.cam && fitted(poseFor(params.cam))) || params.select && fitted(poseFor(params.select)) || fitted(ZONES.building)!
    if (params.free) {
      p = { ...p, az: params.free.az ?? p.az, el: params.free.el ?? p.el, dist: params.free.dist ?? p.dist }
    }
    return p
  }

  const currentPose = (): Pose => {
    const c = controls.current
    const t = c ? c.target : tmpV.set(0, 0, 0)
    const off = camera.position.clone().sub(t)
    const dist = off.length()
    return { target: [t.x, t.y, t.z], az: Math.atan2(off.x, off.z) / DEG, el: Math.asin(off.y / dist) / DEG, dist }
  }

  const flyTo = (to: Pose, dur?: number, t0 = 0, fromPose?: Pose) => {
    const from = fromPose ?? currentPose()
    const travel = Math.hypot(to.target[0] - from.target[0], to.target[1] - from.target[1], to.target[2] - from.target[2]) + Math.abs(to.dist - from.dist) * 0.6
    flight.current = { from, to, t: t0, dur: dur ?? 1.1 + Math.min(travel / 55, 1) * 0.9, kind: 'fly' }
  }

  // posición inicial inmediata (antes del primer render)
  useEffect(() => {
    const target = startPose()
    const qaFly = params.flyT !== null && !!params.cam && !!poseFor(params.cam)
    const home0 = fitted(ZONES.building)!
    const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    const wantIntro = params.intro && !reduced
    const from = wantIntro ? INTRO_FROM : qaFly ? home0 : target
    place(from, camera.position)
    const c = controls.current
    if (c) { c.target.set(...from.target); c.update() }
    camera.lookAt(...from.target)
    if (wantIntro) {
      env.intro = 0
      env.introActive = true
      introTarget.current = target   // la intro arranca recién al entrar a una tienda (screen === 'site')
    } else {
      env.intro = 1
      introPlayed.current = true
      if (qaFly) flyTo(target, undefined, params.flyT ?? 0, home0)
    }
    started.current = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // peticiones de cámara, cambios de selección y entrada desde el mapa
  useEffect(() => {
    let lastReqAt = 0
    const unsub = useUI.subscribe((s, p) => {
      // Al entrar a una tienda desde el mapa (enterSite), la cámara parte siempre de la vista general.
      if (s.siteEnterNonce !== p.siteEnterNonce && s.screen === 'site') {
        home.current = null
        lastInput.current = performance.now()
        const overview = fitted(ZONES.building)!
        const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
        if (!introPlayed.current && params.intro && !reduced) {
          env.intro = 0
          env.introActive = true
          place(INTRO_FROM, camera.position)
          controls.current?.target.set(...INTRO_FROM.target)
          controls.current?.update()
          introTarget.current = overview
          flight.current = null
          gate.current = 0.4
        } else {
          env.intro = 1
          env.introActive = false
          introTarget.current = null
          flight.current = null
          place(overview, camera.position)
          controls.current?.target.set(...overview.target)
          controls.current?.update()
        }
        return
      }
      if (s.cameraRequest && s.cameraRequest !== p.cameraRequest) {
        const pose = fitted(poseFor(s.cameraRequest.target))
        if (!pose) return
        lastReqAt = performance.now()
        const isEq = !!PARTS[s.cameraRequest.target]
        if (isEq && !home.current) home.current = currentPose()
        if (!isEq) home.current = null
        if (flight.current?.kind === 'intro') { env.intro = 1; env.introActive = false }
        flyTo(pose)
      }
      if (s.selectedId !== p.selectedId) {
        if (s.selectedId) {
          if (performance.now() - lastReqAt > 250) {
            const pose = fitted(poseFor(s.selectedId))
            if (pose) {
              if (!home.current) home.current = currentPose()
              if (flight.current?.kind === 'intro') { env.intro = 1; env.introActive = false }
              flyTo(pose)
            }
          }
        } else if (home.current && !s.highlightIds.length) {
          flyTo(home.current)
          home.current = null
        }
      }
    })
    return unsub
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // cualquier interacción del usuario cancela vuelos/intro y reinicia el reposo
  useEffect(() => {
    const el = gl.domElement
    const touch = () => {
      lastInput.current = performance.now()
      if (flight.current && flight.current.kind === 'fly') flight.current = null
      if (flight.current?.kind === 'intro') {
        // saltar la intro al interactuar
        const f = flight.current
        flight.current = null
        env.intro = 1; env.introActive = false
        place(f.to, camera.position)
        controls.current?.target.set(...f.to.target)
        controls.current?.update()
      }
    }
    el.addEventListener('pointerdown', touch)
    el.addEventListener('wheel', touch, { passive: true })
    // Esc cierra un detalle y pide volar a la vista general en ese mismo evento: no debe contar como «el usuario tocó la cámara» (cancelaría ese vuelo).
    const onKey = (e: KeyboardEvent) => { if (e.key !== 'Escape') touch() }
    window.addEventListener('keydown', onKey)
    return () => {
      el.removeEventListener('pointerdown', touch)
      el.removeEventListener('wheel', touch)
      window.removeEventListener('keydown', onKey)
    }
  }, [gl, camera])

  useFrame((_, rawDt) => {
    const c = controls.current
    if (!c || !started.current) return
    const dt = Math.min(rawDt, 0.05)

    // Intro en espera: solo arranca cuando estamos dentro de una tienda (screen === 'site') y los datos están listos.
    if (introTarget.current && !flight.current) {
      const uiNow = useUI.getState()
      const ds = useDataset.getState()
      const dataReady = ds.status === 'ready' || ds.status === 'error'
      const inSite = uiNow.screen === 'site'
      gate.current = dataReady && inSite ? gate.current + dt : 0
      if (gate.current > 0.25 || params.introT !== null) {
        introPlayed.current = true
        flight.current = { from: INTRO_FROM, to: introTarget.current, t: params.introT ?? 0, dur: 2.1, kind: 'intro' }
        introTarget.current = null
      } else if (inSite) {
        tmpV.copy(camera.position).sub(c.target)
        tmpV.applyAxisAngle(camera.up, dt * 0.05)
        camera.position.copy(c.target).add(tmpV)
        c.update()
      }
    }
    const f = flight.current

    if (f) {
      f.t += dt
      const k = clamp01(f.t / f.dur)
      if (f.kind === 'intro') env.intro = k
      const e = f.kind === 'intro' ? easeOutCubic(easeInOutCubic(k) * 0.6 + k * 0.4) : easeInOutCubic(k)
      const dist = Math.exp(lerp(Math.log(f.from.dist), Math.log(f.to.dist), e))
      const lift = f.kind === 'fly' ? 1 + 0.1 * Math.sin(Math.PI * e) * Math.min(1, Math.abs(f.to.dist - f.from.dist) / 30 + 0.3) : 1
      const pose: Pose = {
        target: [lerp(f.from.target[0], f.to.target[0], e), lerp(f.from.target[1], f.to.target[1], e), lerp(f.from.target[2], f.to.target[2], e)],
        az: angleLerp(f.from.az, f.to.az, e),
        el: lerp(f.from.el, f.to.el, e),
        dist: dist * lift,
      }
      c.target.set(...pose.target)
      place(pose, camera.position)
      c.update()
      if (k >= 1) {
        flight.current = null
        if (f.kind === 'intro') { env.intro = 1; env.introActive = false }
      }
    } else {
      // reposo: giro muy lento
      const ui = useUI.getState()
      const idle =
        performance.now() - lastInput.current > 6500 && !ui.selectedId && !ui.highlightIds.length && ui.view === 'building' && !ui.hoveredId
      if (idle) {
        tmpV.copy(camera.position).sub(c.target)
        tmpV.applyAxisAngle(camera.up, dt * 0.018)
        camera.position.copy(c.target).add(tmpV)
      }
      // límites del paneo
      c.target.clamp(MIN, MAX)
      c.update()
    }

    // desplazamiento del encuadre para dejar espacio al HUD (panel izquierdo / paneles derechos)
    // En modo atención (sin paneles laterales) el edificio queda centrado para las tarjetas izquierda/derecha.
    const ui = useUI.getState()
    const leftOpen = useHud.getState().leftOpen
    const wide = size.width >= 1100
    const rightOpen = ui.selectedId !== null || ui.chatOpen
    const tx = wide ? (leftOpen && !rightOpen ? 0.15 : !leftOpen && rightOpen ? -0.1 : 0.0) : 0.0
    const ty = -0.02
    const snap = env.frames < 4 ? 1000 : 1
    shift.current.x = damp(shift.current.x, tx, 3.2 * snap, dt)
    shift.current.y = damp(shift.current.y, ty, 3.2 * snap, dt)
    // sin construir un string por cuadro: se compara el tamaño y el desplazamiento redondeado a 1e-4
    const sx = Math.round(shift.current.x * 1e4), sy = Math.round(shift.current.y * 1e4)
    const ls = lastShift.current
    if (ls.w !== size.width || ls.h !== size.height || ls.x !== sx || ls.y !== sy) {
      ls.w = size.width; ls.h = size.height; ls.x = sx; ls.y = sy
      camera.setViewOffset(size.width, size.height, -shift.current.x * size.width, -shift.current.y * size.height, size.width, size.height)
    }
  }, -50)

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.07}
      rotateSpeed={0.55}
      zoomSpeed={0.8}
      panSpeed={0.7}
      minDistance={7}
      maxDistance={190}
      minPolarAngle={0.12}
      maxPolarAngle={Math.PI * 0.485}
      screenSpacePanning
    />
  )
}
