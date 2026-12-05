/**
 * Parámetros de depuración por querystring (para capturas de QA):
 *   ?cam=roof|yard|floor-2|building|<id de equipo>   cámara inicial
 *   ?hour=13                                          hora del reloj (0–24)
 *   ?select=chiller-1                                 selecciona un equipo
 *   ?intro=0                                          salta la intro cinematográfica
 *   ?metric=cost|power  ?day=weekend|weekday  ?view=unifilar|building
 *   ?hl=chiller-1,chiller-2                           equipos resaltados
 *   ?hover=chiller-1                                  fuerza hover (captura de la etiqueta)
 *   ?az=40&el=25&dist=80                              cámara libre (grados, metros)
 *   ?introT=1.5                                       salta la intro al segundo indicado (QA de la intro)
 *   ?cam=chiller-1&flyT=0.6                           QA de vuelos: parte de la vista general y salta al segundo indicado del vuelo
 *   ?q=0|1|2                                          fuerza la calidad (0 = máxima: AO + resolución completa; 1 o 2 = mínima: sin AO, dpr 1). Sin ?q se adapta sola (quality.ts)
 *   ?stats=1                                          contador de FPS (+ expone window.__vatio para perfilar)
 *   ?merge=0                                          no fusiona la geometría estática (comparar con/sin fusión)
 *   ?hud=0                                            oculta el HUD (captura limpia de la escena)
 *   ?welcome=0                                        (lo lee la UI) salta la pantalla de bienvenida
 */
function read() {
  if (typeof window === 'undefined') return new URLSearchParams()
  return new URLSearchParams(window.location.search)
}

const num = (v: string | null) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null)

export function sceneParams() {
  const q = read()
  const az = num(q.get('az')), el = num(q.get('el')), dist = num(q.get('dist'))
  return {
    cam: q.get('cam'),
    hour: num(q.get('hour')),
    select: q.get('select'),
    intro: q.get('intro') !== '0',
    metric: q.get('metric') === 'cost' ? ('cost' as const) : q.get('metric') === 'power' ? ('power' as const) : null,
    day: q.get('day') === 'weekend' ? ('weekend' as const) : q.get('day') === 'weekday' ? ('weekday' as const) : null,
    view: q.get('view') === 'unifilar' ? ('unifilar' as const) : q.get('view') === 'building' ? ('building' as const) : null,
    hl: (q.get('hl') ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    hover: q.get('hover'),
    free: az !== null || el !== null || dist !== null ? { az, el, dist } : null,
    introT: num(q.get('introT')),
    flyT: num(q.get('flyT')),
    q: q.get('q') !== null && [0, 1, 2].includes(Number(q.get('q'))) ? (Number(q.get('q')) as 0 | 1 | 2) : null,
    stats: q.get('stats') === '1',
    merge: q.get('merge') !== '0',
    hud: q.get('hud') !== '0',
  }
}

export type SceneParams = ReturnType<typeof sceneParams>
