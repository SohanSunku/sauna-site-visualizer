import * as THREE from 'three'
import { mulberry32 } from '../props/generators'

/** A handful of flat-bottomed low-poly puffs drifting overhead. */
export class Clouds {
  readonly group = new THREE.Group()
  private speeds: number[] = []

  constructor(seed = 7) {
    const rnd = mulberry32(seed)
    // unlit: clouds seen from below would otherwise go dark
    const mat = new THREE.MeshBasicMaterial({ color: 0xf7fafc, fog: false })
    mat.userData.shared = true
    for (let i = 0; i < 6; i++) {
      const cloud = new THREE.Group()
      const puffs = 3 + Math.floor(rnd() * 3)
      for (let k = 0; k < puffs; k++) {
        const r = 8 + rnd() * 10
        const geo = new THREE.IcosahedronGeometry(r, 1)
        geo.scale(1.4, 0.55, 1)
        geo.userData.cached = true
        const m = new THREE.Mesh(geo, mat)
        m.position.set((k - puffs / 2) * r * 1.1, rnd() * 4, (rnd() - 0.5) * r)
        cloud.add(m)
      }
      cloud.position.set((rnd() - 0.5) * 900, 130 + rnd() * 60, (rnd() - 0.5) * 900)
      this.speeds.push(1.5 + rnd() * 2)
      this.group.add(cloud)
    }
  }

  update(dt: number) {
    this.group.children.forEach((cloud, i) => {
      cloud.position.x += this.speeds[i] * dt
      if (cloud.position.x > 550) cloud.position.x = -550
    })
  }
}
