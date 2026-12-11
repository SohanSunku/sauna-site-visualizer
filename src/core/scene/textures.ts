import * as THREE from 'three'

/**
 * Procedural canvas textures — subtle, palette-neutral maps that break up the
 * flat matte look without pulling in image assets. All near-white so they
 * MULTIPLY into a material's color rather than replacing it.
 *
 * UV convention: the geometry we texture carries UVs in FEET (ExtrudeGeometry's
 * world UV generator, and the planar UVs we stamp on roof slabs), so `repeatFt`
 * is the real-world size of one texture tile.
 */

const cache = new Map<string, THREE.Texture>()

/** no canvas under vitest/node — callers treat a null map as "flat color" */
const canvasAvailable = typeof document !== 'undefined'

function fromCanvas(
  key: string,
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
): THREE.Texture | null {
  if (!canvasAvailable) return null
  const hit = cache.get(key)
  if (hit) return hit
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  draw(ctx, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  cache.set(key, tex)
  return tex
}

/** deterministic noise so textures are stable across reloads */
function rnd(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0
    return a / 4294967296
  }
}

/**
 * A tile of `base` scaled to `repeatFt` feet. Textures are shared, so the
 * repeat has to be baked into the cache key — cloning shares the image data.
 */
function tiled(base: THREE.Texture | null, key: string, repeatFt: number): THREE.Texture | null {
  if (!base) return null
  const hit = cache.get(key)
  if (hit) return hit
  const tex = base.clone()
  tex.needsUpdate = true
  tex.repeat.set(1 / repeatFt, 1 / repeatFt)
  cache.set(key, tex)
  return tex
}

/** soft mottling for stucco — kills the plastic flatness of a solid fill */
export function stuccoMap(repeatFt = 8): THREE.Texture | null {
  const base = fromCanvas('stucco', 256, (ctx, s) => {
    const r = rnd(7)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, s, s)
    // large soft patches, then fine grain
    for (let i = 0; i < 90; i++) {
      const g = 236 + Math.floor(r() * 18)
      ctx.fillStyle = `rgba(${g},${g},${g - 2},0.5)`
      ctx.beginPath()
      ctx.arc(r() * s, r() * s, 6 + r() * 26, 0, Math.PI * 2)
      ctx.fill()
    }
    for (let i = 0; i < 5000; i++) {
      const g = 232 + Math.floor(r() * 24)
      ctx.fillStyle = `rgba(${g},${g},${g},0.35)`
      ctx.fillRect(r() * s, r() * s, 1.5, 1.5)
    }
  })
  return tiled(base, `stucco:${repeatFt}`, repeatFt)
}

/**
 * Linear plank lines for wood soffits and ceilings — the single most
 * recognizable material in the reference renderings.
 */
export function plankMap(repeatFt = 3): THREE.Texture | null {
  const base = fromCanvas('plank', 256, (ctx, s) => {
    const r = rnd(19)
    const planks = 4
    const w = s / planks
    for (let i = 0; i < planks; i++) {
      const g = 226 + Math.floor(r() * 30)
      ctx.fillStyle = `rgb(${g},${Math.floor(g * 0.985)},${Math.floor(g * 0.96)})`
      ctx.fillRect(i * w, 0, w, s)
      // grain streaks along the plank
      for (let k = 0; k < 26; k++) {
        const gg = 214 + Math.floor(r() * 30)
        ctx.fillStyle = `rgba(${gg},${gg},${gg},0.35)`
        ctx.fillRect(i * w + r() * w, r() * s, 1, 12 + r() * 40)
      }
      // shadow groove between boards
      ctx.fillStyle = 'rgba(120,104,88,0.55)'
      ctx.fillRect(i * w, 0, 2, s)
    }
  })
  return tiled(base, `plank:${repeatFt}`, repeatFt)
}

/** large-format paving with pale joints, for stone terraces and pool decks */
export function paverMap(repeatFt = 8): THREE.Texture | null {
  const base = fromCanvas('paver', 256, (ctx, s) => {
    const r = rnd(31)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, s, s)
    const cols = 2
    const rows = 4
    const cw = s / cols
    const ch = s / rows
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const g = 240 + Math.floor(r() * 15)
        ctx.fillStyle = `rgb(${g},${g},${g - 3})`
        // half-stagger every other course, joint left as the lighter gap
        const ox = y % 2 ? cw / 2 : 0
        ctx.fillRect(x * cw + ox + 1.5, y * ch + 1.5, cw - 3, ch - 3)
        ctx.fillRect(x * cw + ox - cw + 1.5, y * ch + 1.5, cw - 3, ch - 3)
      }
    }
  })
  return tiled(base, `paver:${repeatFt}`, repeatFt)
}
