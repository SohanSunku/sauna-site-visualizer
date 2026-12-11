import * as THREE from 'three'

/**
 * Steam wisps rising from the sauna chimney — the money shot on sales calls.
 * ~18 camera-facing sprites cycling through rise / wobble / grow / fade.
 */

const COUNT = 18
const LIFE = 4.5 // seconds

let steamTexture: THREE.Texture | null = null

function getTexture(): THREE.Texture {
  if (steamTexture) return steamTexture
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2)
  grad.addColorStop(0, 'rgba(255,255,255,0.9)')
  grad.addColorStop(0.55, 'rgba(255,255,255,0.35)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  steamTexture = new THREE.CanvasTexture(canvas)
  return steamTexture
}

interface Particle {
  sprite: THREE.Sprite
  age: number
  phase: number
  speed: number
}

export class SteamEmitter {
  readonly group = new THREE.Group()
  private particles: Particle[] = []

  constructor() {
    const tex = getTexture()
    for (let i = 0; i < COUNT; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        opacity: 0,
      })
      const sprite = new THREE.Sprite(mat)
      const p: Particle = {
        sprite,
        age: (i / COUNT) * LIFE, // staggered start
        phase: Math.random() * Math.PI * 2,
        speed: 1.6 + Math.random() * 0.8,
      }
      this.particles.push(p)
      this.group.add(sprite)
    }
  }

  update(dt: number) {
    if (!this.group.visible) return
    for (const p of this.particles) {
      p.age += dt
      if (p.age > LIFE) {
        p.age -= LIFE
        p.phase = Math.random() * Math.PI * 2
      }
      const t = p.age / LIFE
      const y = p.age * p.speed
      p.sprite.position.set(
        Math.sin(p.age * 1.1 + p.phase) * (0.3 + t * 1.2),
        y,
        Math.cos(p.age * 0.9 + p.phase) * (0.3 + t * 1.2),
      )
      const scale = 1.2 + t * 4
      p.sprite.scale.setScalar(scale)
      const fadeIn = Math.min(1, t / 0.15)
      const fadeOut = 1 - Math.max(0, (t - 0.35) / 0.65)
      ;(p.sprite.material as THREE.SpriteMaterial).opacity = 0.32 * fadeIn * fadeOut
    }
  }

  dispose() {
    for (const p of this.particles) p.sprite.material.dispose()
  }
}
