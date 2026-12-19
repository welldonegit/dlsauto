/**
 * Halloween bats (owner 19.12, DEV_CONTEXT §5) — 1:1 with the export
 * (`DLSAuto-Головна.dc.html`, script `bats`): 18 bats burst once from a point
 * at 50% / 42% of the viewport and fly out past its edges; the layer is removed
 * when the last one is gone. Wings flap on `.dls-bat__wings` (CSS keyframes,
 * transform only); the flight is Web Animations on transform + opacity.
 * Artwork (fill, orange glow, path data, sizes) is the export's — not UI tokens,
 * like the sticker drawings; colours live in `.dls-bat` (globals.css).
 *
 * Loaded on demand by HomeSeasonEffects (home page only, active Halloween
 * season, after the page load, never under prefers-reduced-motion). Returns a
 * stop function: cancels the flight and removes the layer; `onDone` — when the
 * last bat is gone.
 */

const BAT_N = 18
const SVG_NS = 'http://www.w3.org/2000/svg'
const WING_L = 'M46 20C36 8 20 4 0 8c8 4 10 10 10 18 6-4 12-4 16 0 4-4 10-4 14 0 2-2 4-4 6-6z'
const WING_R = 'M54 20C64 8 80 4 100 8c-8 4-10 10-10 18-6-4-12-4-16 0-4-4-10-4-14 0-2-2-4-4-6-6z'
const BODY = 'M50 34c-4 0-6-5-6-10l-2-10 5 4h6l5-4-2 10c0 5-2 10-6 10z'

function path(d: string): SVGPathElement {
  const p = document.createElementNS(SVG_NS, 'path')
  p.setAttribute('d', d)
  return p
}

function batSvg(size: number): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 100 40')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size * 0.4))
  svg.setAttribute('aria-hidden', 'true')
  const wings = document.createElementNS(SVG_NS, 'g')
  wings.setAttribute('class', 'dls-bat__wings')
  wings.append(path(WING_L), path(WING_R))
  svg.append(wings, path(BODY))
  return svg
}

export function startBats(onDone: () => void): () => void {
  const layer = document.createElement('div')
  layer.className = 'dls-bats'
  layer.setAttribute('aria-hidden', 'true')

  const vw = window.innerWidth
  const vh = window.innerHeight
  const R = Math.hypot(vw, vh) * 0.75
  const anims: Animation[] = []
  let max = 0

  for (let i = 0; i < BAT_N; i++) {
    const size = 110 + ((i * 37) % 5) * 22
    const el = document.createElement('div')
    el.className = 'dls-bat'
    el.append(batSvg(size))
    layer.append(el)

    const ang = (i / BAT_N) * Math.PI * 2 + (Math.random() - 0.5) * 0.5
    const dist = R * (0.8 + Math.random() * 0.4)
    const dx = Math.cos(ang) * dist
    const dy = Math.sin(ang) * dist - 80
    const mx = dx * 0.35 + (Math.random() - 0.5) * 120
    const my = dy * 0.35 - 40 - Math.random() * 60
    const delay = Math.random() * 900
    const dur = 3800 + Math.random() * 1600
    max = Math.max(max, delay + dur)
    const flip = dx < 0 ? -1 : 1
    anims.push(
      el.animate(
        [
          {
            transform: `translate(-50%,-50%) translate(0,0) scale(${0.5 * flip},0.5)`,
            opacity: 0,
          },
          {
            transform: `translate(-50%,-50%) translate(${mx}px,${my}px) scale(${1.1 * flip},1.1) rotate(${flip * 8}deg)`,
            opacity: 1,
            offset: 0.4,
          },
          {
            transform: `translate(-50%,-50%) translate(${dx}px,${dy}px) scale(${1.8 * flip},1.8) rotate(${flip * -6}deg)`,
            opacity: 1,
          },
        ],
        { duration: dur, delay, easing: 'cubic-bezier(0.4, 0, 0.6, 1)', fill: 'both' },
      ),
    )
  }

  document.body.appendChild(layer)
  let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
    stop()
    onDone()
  }, max + 100)

  function stop() {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    for (const a of anims) a.cancel()
    anims.length = 0
    layer.remove()
  }
  return stop
}
