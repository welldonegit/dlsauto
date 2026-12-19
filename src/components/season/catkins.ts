/**
 * Easter willow catkins (owner 19.12, DEV_CONTEXT §5) — no Claude Design export
 * (owner's decision, PROJECT_CONTEXT): the look comes from the design system.
 * One fixed <canvas> (`.dls-catkins`, the snow / bats layer: over the content,
 * under the sticky header, drop-downs, dialogs; never takes a pointer).
 *
 * ~24 catkins appear above the top edge at random within ~2 s, fall slowly
 * through the first screen with a light sway and a slow turn, and fade out
 * near its bottom; the whole effect is under 9 s, then the canvas is removed.
 *
 * The catkin — a fluffy elongated oval, silver-grey with a lighter highlight and
 * a small dark bud scale at its base — is drawn once into a sprite (cool
 * neutral tokens only, no pure black / white, no primary; no blur, no filters)
 * and stamped with drawImage on every frame.
 *
 * Loaded on demand by HomeSeasonEffects (home page only, Easter season, after
 * the page load, never under prefers-reduced-motion). Returns a stop function;
 * `onDone` — when the last catkin has faded.
 */

type Catkin = {
  delay: number // s
  dur: number // s, fall time
  x: number
  size: number // px, catkin length 8–14
  sway: number
  freq: number
  phase: number
  angle: number // rad, base tilt
  spin: number // rad/s, slow turn
  pend: number // rad, pendulum swing
}

const COUNT = 24
const SPAWN = 2 // s, spread of appearances
const FALL_MIN = 5.2 // s
const FALL_MAX = 6.6 // s → last one ends before SPAWN + FALL_MAX = 8.6 s
const FADE_FROM = 0.72 // fraction of the screen height where fading starts
const SPRITE_LEN = 14 // px, the largest catkin
const SPRITE_PAD = 2 // px around the drawing (fluff)

function tokens(): { body: string; fluff: string; light: string; scale: string } {
  const css = getComputedStyle(document.documentElement)
  const v = (name: string) => css.getPropertyValue(name).trim()
  return {
    body: v('--color-neutral-400'),
    fluff: v('--color-neutral-300'),
    light: v('--color-neutral-100'),
    scale: v('--color-neutral-800'),
  }
}

/** The catkin drawn once, upright (base at the bottom), at device resolution. */
function makeSprite(dpr: number): HTMLCanvasElement {
  const c = tokens()
  const w = SPRITE_LEN * 0.56 + SPRITE_PAD * 2
  const h = SPRITE_LEN + SPRITE_PAD * 2
  const sprite = document.createElement('canvas')
  sprite.width = Math.ceil(w * dpr)
  sprite.height = Math.ceil(h * dpr)
  const g = sprite.getContext('2d')
  if (!g) return sprite
  g.scale(dpr, dpr)

  const cx = w / 2
  const cy = SPRITE_PAD + SPRITE_LEN * 0.44
  const rx = SPRITE_LEN * 0.25
  const ry = SPRITE_LEN * 0.4

  // Fluff: short hairs around the oval, lighter than the body.
  g.strokeStyle = c.fluff
  g.lineWidth = 0.6
  g.lineCap = 'round'
  for (let i = 0; i < 28; i++) {
    const t = (i / 28) * Math.PI * 2
    const ex = cx + Math.cos(t) * rx
    const ey = cy + Math.sin(t) * ry
    g.beginPath()
    g.moveTo(ex, ey)
    g.lineTo(cx + Math.cos(t) * (rx + 1.3), cy + Math.sin(t) * (ry + 1.3))
    g.stroke()
  }

  // Body.
  g.fillStyle = c.body
  g.beginPath()
  g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
  g.fill()

  // Highlight — a smaller lighter oval, up and to the left.
  g.fillStyle = c.light
  g.globalAlpha = 0.85
  g.beginPath()
  g.ellipse(cx - rx * 0.3, cy - ry * 0.25, rx * 0.38, ry * 0.5, -0.2, 0, Math.PI * 2)
  g.fill()
  g.globalAlpha = 1

  // Bud scale at the base: a small dark cup.
  const by = cy + ry - 0.6
  g.fillStyle = c.scale
  g.beginPath()
  g.moveTo(cx - rx * 0.6, by)
  g.quadraticCurveTo(cx, by + SPRITE_LEN * 0.2, cx + rx * 0.6, by)
  g.quadraticCurveTo(cx, by + SPRITE_LEN * 0.06, cx - rx * 0.6, by)
  g.fill()

  return sprite
}

function makeCatkin(w: number): Catkin {
  return {
    delay: Math.random() * SPAWN,
    dur: FALL_MIN + Math.random() * (FALL_MAX - FALL_MIN),
    x: 12 + Math.random() * Math.max(w - 24, 0),
    size: 8 + Math.random() * 6,
    sway: 8 + Math.random() * 14,
    freq: 0.25 + Math.random() * 0.3,
    phase: Math.random() * Math.PI * 2,
    angle: (Math.random() - 0.5) * 1.2,
    spin: (Math.random() < 0.5 ? -1 : 1) * (0.15 + Math.random() * 0.35),
    pend: 0.25 + Math.random() * 0.25,
  }
}

export function startCatkins(onDone: () => void): () => void {
  const canvas = document.createElement('canvas')
  canvas.className = 'dls-catkins'
  canvas.setAttribute('aria-hidden', 'true')
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    onDone()
    return () => {}
  }
  document.body.appendChild(canvas)

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const sprite = makeSprite(dpr)
  const sw = sprite.width / dpr
  const sh = sprite.height / dpr

  let w = 0
  let h = 0
  const resize = () => {
    w = window.innerWidth
    h = window.innerHeight
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  resize()

  const catkins = Array.from({ length: COUNT }, () => makeCatkin(w))
  const end = Math.max(...catkins.map((c) => c.delay + c.dur))

  let raf: number | undefined
  let last: number | undefined
  let t = 0
  let stopped = false

  const frame = (now: number) => {
    // Accumulated time (capped step): a hidden tab pauses the fall, not skips it.
    const dt = last === undefined ? 0 : Math.min((now - last) / 1000, 0.05)
    last = now
    t += dt
    if (t >= end) {
      stop()
      onDone()
      return
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (const c of catkins) {
      const local = t - c.delay
      if (local < 0 || local > c.dur) continue
      const p = local / c.dur
      const top = -sh
      const bottom = h * 0.98
      const y = top + (bottom - top) * p
      const x = c.x + Math.sin(local * c.freq * Math.PI * 2 + c.phase) * c.sway
      const rot =
        c.angle + c.spin * local + Math.sin(local * c.freq * Math.PI * 2 + c.phase) * c.pend
      const fadeIn = Math.min(local / 0.4, 1)
      const yFrac = y / h
      const fadeOut =
        yFrac <= FADE_FROM ? 1 : Math.max(0, 1 - (yFrac - FADE_FROM) / (0.98 - FADE_FROM))
      const k = c.size / SPRITE_LEN
      ctx.globalAlpha = fadeIn * fadeOut
      ctx.setTransform(
        dpr * k * Math.cos(rot),
        dpr * k * Math.sin(rot),
        -dpr * k * Math.sin(rot),
        dpr * k * Math.cos(rot),
        dpr * x,
        dpr * y,
      )
      ctx.drawImage(sprite, -sw / 2, -sh / 2, sw, sh)
    }
    raf = requestAnimationFrame(frame)
  }

  window.addEventListener('resize', resize)
  raf = requestAnimationFrame(frame)

  function stop() {
    if (stopped) return
    stopped = true
    if (raf !== undefined) cancelAnimationFrame(raf)
    raf = undefined // reset the id, not only cancel (StrictMode note, CLAUDE.md)
    window.removeEventListener('resize', resize)
    canvas.remove()
  }
  return stop
}
