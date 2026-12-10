/**
 * New-year snow (owner 10.12, DEV_CONTEXT §5). One fixed <canvas> over the page
 * (`.dls-snow`: pointer-events none, under the sticky header, drawers and
 * dialogs). Sparse fine particles of different size and opacity, slow fall with
 * a gentle sideways sway; the smaller and fainter a flake, the slower it falls —
 * that gives the depth. Each flake is a white core with a faint cool-grey rim
 * (both colours are tokens), so it reads on dark and on light sections alike.
 * Plain filled circles — no blur, no filters.
 *
 * Loaded on demand by SeasonEffects (only in the new-year season, after the
 * page load, never under prefers-reduced-motion). Half the flakes below 768px.
 * The loop stops while the tab is hidden. Returns a stop function.
 */

type Flake = {
  x: number
  y: number
  r: number
  a: number
  vy: number
  sway: number
  freq: number
  phase: number
}

const MOBILE = '(max-width: 767px)'
const COUNT_DESKTOP = 64
const COUNT_MOBILE = COUNT_DESKTOP / 2

function makeFlake(w: number, h: number, anywhere: boolean): Flake {
  const z = Math.random() // 0 = far, 1 = near
  return {
    x: Math.random() * w,
    y: anywhere ? Math.random() * h : -8,
    r: 0.6 + z * 1.7,
    a: 0.35 + z * 0.5,
    vy: 10 + z * 28,
    sway: 6 + z * 16,
    freq: 0.12 + Math.random() * 0.25,
    phase: Math.random() * Math.PI * 2,
  }
}

export function startSnow(): () => void {
  const canvas = document.createElement('canvas')
  canvas.className = 'dls-snow'
  canvas.setAttribute('aria-hidden', 'true')
  document.body.appendChild(canvas)
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    canvas.remove()
    return () => {}
  }

  const css = getComputedStyle(document.documentElement)
  const core = css.getPropertyValue('--color-neutral-white').trim()
  const rim = css.getPropertyValue('--color-neutral-400').trim()
  const mobile = window.matchMedia(MOBILE)

  let w = 0
  let h = 0
  let flakes: Flake[] = []
  let raf: number | undefined
  let last: number | undefined
  let t = 0

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    w = window.innerWidth
    h = window.innerHeight
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const count = mobile.matches ? COUNT_MOBILE : COUNT_DESKTOP
    if (flakes.length > count) flakes = flakes.slice(0, count)
    while (flakes.length < count) flakes.push(makeFlake(w, h, true))
    for (const f of flakes) if (f.x > w) f.x = Math.random() * w
  }

  const frame = (now: number) => {
    const dt = last === undefined ? 0 : Math.min((now - last) / 1000, 0.05)
    last = now
    t += dt
    ctx.clearRect(0, 0, w, h)
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i]
      f.y += f.vy * dt
      if (f.y - f.r > h) {
        flakes[i] = makeFlake(w, h, false)
        continue
      }
      const x = f.x + Math.sin(t * f.freq * Math.PI * 2 + f.phase) * f.sway
      ctx.globalAlpha = f.a * 0.35
      ctx.fillStyle = rim
      ctx.beginPath()
      ctx.arc(x, f.y, f.r + 0.75, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = f.a
      ctx.fillStyle = core
      ctx.beginPath()
      ctx.arc(x, f.y, f.r, 0, Math.PI * 2)
      ctx.fill()
    }
    raf = requestAnimationFrame(frame)
  }

  const play = () => {
    if (raf !== undefined) return
    last = undefined
    raf = requestAnimationFrame(frame)
  }
  const pause = () => {
    if (raf !== undefined) cancelAnimationFrame(raf)
    raf = undefined // reset the id, not only cancel (StrictMode note, CLAUDE.md)
  }
  const onVisibility = () => (document.hidden ? pause() : play())

  resize()
  window.addEventListener('resize', resize)
  document.addEventListener('visibilitychange', onVisibility)
  if (!document.hidden) play()
  // Fade in (opacity only) on the next frame.
  requestAnimationFrame(() => canvas.setAttribute('data-on', ''))

  return () => {
    pause()
    window.removeEventListener('resize', resize)
    document.removeEventListener('visibilitychange', onVisibility)
    canvas.remove()
  }
}
