import { Line2 } from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import type { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import type * as THREE from 'three'
import type { Pt2 } from '../../core/doc/schema'

const Y = 0.06

/**
 * Managed preview polyline: recreates its Line2 when the point count changes
 * (LineGeometry cannot grow), updates in place otherwise.
 */
export class PreviewLine {
  private line: Line2 | null = null
  private count = 0

  constructor(
    private group: THREE.Group,
    private material: LineMaterial,
  ) {}

  set(pts: Pt2[]) {
    if (pts.length < 2) {
      this.clear()
      return
    }
    const positions: number[] = []
    for (const p of pts) positions.push(p.x, Y, -p.y)
    if (!this.line || this.count !== pts.length) {
      this.dispose()
      const geo = new LineGeometry()
      geo.setPositions(positions)
      this.line = new Line2(geo, this.material)
      this.count = pts.length
      this.group.add(this.line)
    } else {
      this.line.geometry.setPositions(positions)
    }
    this.line.computeLineDistances()
  }

  clear() {
    this.dispose()
  }

  private dispose() {
    if (this.line) {
      this.group.remove(this.line)
      this.line.geometry.dispose()
      this.line = null
      this.count = 0
    }
  }
}
