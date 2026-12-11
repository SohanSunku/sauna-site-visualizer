import * as THREE from 'three'
import type { Pt2 } from '../../core/doc/schema'
import { tessellate } from '../../core/geometry/polyline'
import { useDoc } from '../store'

/**
 * Snapping engine. Candidates are gathered in world space from the sketch
 * entities, but scored in SCREEN space so snap radius feels constant at any
 * zoom. Priority: endpoint > midpoint > on-edge > grid. Shift with an anchor
 * locks direction to the nearest 45° (ortho/polar).
 */

export type SnapKind = 'endpoint' | 'midpoint' | 'on-edge' | 'grid' | 'ortho' | null

export interface SnapResult {
  point: Pt2
  kind: SnapKind
}

const RADIUS: Record<Exclude<SnapKind, 'grid' | 'ortho' | null>, number> = {
  endpoint: 12,
  midpoint: 10,
  'on-edge': 8,
}
const PRIORITY: Record<Exclude<SnapKind, 'grid' | 'ortho' | null>, number> = {
  endpoint: 0,
  midpoint: 1,
  'on-edge': 2,
}

export interface SnapOptions {
  /** previous vertex of the in-progress element, enables ortho lock */
  anchor?: Pt2
  /** shift held: lock to nearest 45° from anchor */
  ortho?: boolean
  gridSnap: boolean
  gridSizeFt: number
}

interface CachedEntity {
  rev: number
  pts: Pt2[]
  closed: boolean
}

export class SnapEngine {
  private cache = new Map<string, CachedEntity>()

  constructor(
    private getCamera: () => THREE.Camera,
    private canvas: HTMLCanvasElement,
  ) {}

  /** world (doc feet) -> canvas client px */
  toScreen(p: Pt2): { x: number; y: number } {
    const v = new THREE.Vector3(p.x, 0, -p.y).project(this.getCamera())
    const r = this.canvas.getBoundingClientRect()
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height }
  }

  compute(raw: Pt2, client: { x: number; y: number }, opts: SnapOptions): SnapResult {
    // ortho lock dominates entity snapping — CAD muscle memory
    if (opts.ortho && opts.anchor) {
      return this.orthoSnap(raw, opts)
    }

    const best = this.bestEntitySnap(raw, client)
    if (best) return best

    if (opts.gridSnap) {
      const g = opts.gridSizeFt
      return { point: { x: Math.round(raw.x / g) * g, y: Math.round(raw.y / g) * g }, kind: 'grid' }
    }
    return { point: raw, kind: null }
  }

  private orthoSnap(raw: Pt2, opts: SnapOptions): SnapResult {
    const a = opts.anchor!
    const dx = raw.x - a.x
    const dy = raw.y - a.y
    const ang = Math.atan2(dy, dx)
    const snapped = (Math.round(ang / (Math.PI / 4)) * Math.PI) / 4
    const u = { x: Math.cos(snapped), y: Math.sin(snapped) }
    let len = dx * u.x + dy * u.y
    if (opts.gridSnap) len = Math.round(len / opts.gridSizeFt) * opts.gridSizeFt
    return { point: { x: a.x + u.x * len, y: a.y + u.y * len }, kind: 'ortho' }
  }

  private bestEntitySnap(raw: Pt2, client: { x: number; y: number }): SnapResult | null {
    this.refreshCache()
    let best: { point: Pt2; kind: Exclude<SnapKind, 'grid' | 'ortho' | null>; dist: number } | null = null

    const consider = (point: Pt2, kind: Exclude<SnapKind, 'grid' | 'ortho' | null>) => {
      const s = this.toScreen(point)
      const dist = Math.hypot(s.x - client.x, s.y - client.y)
      if (dist > RADIUS[kind]) return
      if (
        !best ||
        PRIORITY[kind] < PRIORITY[best.kind] ||
        (PRIORITY[kind] === PRIORITY[best.kind] && dist < best.dist)
      ) {
        best = { point, kind, dist }
      }
    }

    for (const { pts, closed } of this.cache.values()) {
      const segCount = closed ? pts.length : pts.length - 1
      for (let i = 0; i < pts.length; i++) consider(pts[i], 'endpoint')
      for (let i = 0; i < segCount; i++) {
        const a = pts[i]
        const b = pts[(i + 1) % pts.length]
        consider({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 'midpoint')
        const proj = closestOnSegment(raw, a, b)
        if (proj) consider(proj, 'on-edge')
      }
    }
    if (!best) return null
    const b = best as { point: Pt2; kind: Exclude<SnapKind, 'grid' | 'ortho' | null> }
    return { point: b.point, kind: b.kind }
  }

  private refreshCache() {
    const doc = useDoc.getState().doc
    const seen = new Set<string>()
    for (const e of doc.sketch) {
      seen.add(e.id)
      const cached = this.cache.get(e.id)
      if (!cached || cached.rev !== e.rev) {
        this.cache.set(e.id, { rev: e.rev, pts: tessellate(e), closed: e.closed })
      }
    }
    for (const id of this.cache.keys()) {
      if (!seen.has(id)) this.cache.delete(id)
    }
  }
}

function closestOnSegment(p: Pt2, a: Pt2, b: Pt2): Pt2 | null {
  const abx = b.x - a.x
  const aby = b.y - a.y
  const len2 = abx * abx + aby * aby
  if (len2 < 1e-12) return null
  let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2
  t = Math.max(0, Math.min(1, t))
  return { x: a.x + abx * t, y: a.y + aby * t }
}
