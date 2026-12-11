import * as THREE from 'three'
import type { Pt2, SketchEntity } from '../doc/schema'

/**
 * Bulge polyline utilities (DXF convention). bulge = tan(includedAngle / 4);
 * 0 = straight. Positive bulge sweeps CCW from this vert to the next, which
 * bows the arc to the RIGHT of the direction of travel.
 */

const ARC_SEG_ANGLE = Math.PI / 24 // ~7.5° per tessellated arc step

/** Tessellate entity to flat 2D points (doc coords, feet). */
export function tessellate(e: SketchEntity): Pt2[] {
  const out: Pt2[] = []
  const n = e.verts.length
  const segCount = e.closed ? n : n - 1
  for (let i = 0; i < segCount; i++) {
    const a = e.verts[i]
    const b = e.verts[(i + 1) % n]
    out.push({ x: a.x, y: a.y })
    if (a.bulge !== 0) {
      for (const p of arcPoints(a, b, a.bulge)) out.push(p)
    }
  }
  if (!e.closed && n > 0) {
    const last = e.verts[n - 1]
    out.push({ x: last.x, y: last.y })
  }
  return out
}

function arcPoints(a: Pt2, b: Pt2, bulge: number): Pt2[] {
  const theta = 4 * Math.atan(bulge) // included angle, signed
  const chord = Math.hypot(b.x - a.x, b.y - a.y)
  if (chord < 1e-9) return []
  const radius = chord / (2 * Math.sin(theta / 2))
  // center: perpendicular from chord midpoint
  const mx = (a.x + b.x) / 2
  const my = (a.y + b.y) / 2
  const d = Math.sqrt(Math.max(0, radius * radius - (chord / 2) ** 2)) * Math.sign(bulge) * (Math.abs(theta) > Math.PI ? -1 : 1)
  const ux = -(b.y - a.y) / chord
  const uy = (b.x - a.x) / chord
  const cx = mx + ux * d
  const cy = my + uy * d
  const a0 = Math.atan2(a.y - cy, a.x - cx)
  const steps = Math.max(2, Math.ceil(Math.abs(theta) / ARC_SEG_ANGLE))
  const pts: Pt2[] = []
  for (let s = 1; s < steps; s++) {
    const ang = a0 + (theta * s) / steps
    pts.push({ x: cx + Math.abs(radius) * Math.cos(ang), y: cy + Math.abs(radius) * Math.sin(ang) })
  }
  return pts
}

/** Closed entity -> THREE.Shape in doc coords (x, y). */
export function toShape(e: SketchEntity): THREE.Shape {
  const pts = tessellate(e)
  const shape = new THREE.Shape()
  pts.forEach((p, i) => (i === 0 ? shape.moveTo(p.x, p.y) : shape.lineTo(p.x, p.y)))
  shape.closePath()
  return shape
}

export function signedArea(pts: Pt2[]): number {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    a += p.x * q.y - q.x * p.y
  }
  return a / 2
}

/**
 * Bulge for the arc from S to E passing through P (3-point arc).
 * Returns 0 for (near-)collinear points — callers fall back to a straight segment.
 */
export function bulgeFrom3Points(s: Pt2, e: Pt2, p: Pt2): number {
  const c = circumcenter(s, e, p)
  if (!c) return 0
  const a0 = Math.atan2(s.y - c.y, s.x - c.x)
  const a1 = Math.atan2(e.y - c.y, e.x - c.x)
  const ap = Math.atan2(p.y - c.y, p.x - c.x)
  // CCW sweep from a0 to a1, and where P sits inside it
  const ccwSweep = norm2pi(a1 - a0)
  const ccwToP = norm2pi(ap - a0)
  const theta = ccwToP <= ccwSweep ? ccwSweep : -(2 * Math.PI - ccwSweep)
  return Math.tan(theta / 4)
}

export function circumcenter(a: Pt2, b: Pt2, c: Pt2): Pt2 | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y))
  if (Math.abs(d) < 1e-9) return null
  const a2 = a.x * a.x + a.y * a.y
  const b2 = b.x * b.x + b.y * b.y
  const c2 = c.x * c.x + c.y * c.y
  return {
    x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d,
    y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d,
  }
}

function norm2pi(a: number): number {
  const t = a % (2 * Math.PI)
  return t < 0 ? t + 2 * Math.PI : t
}

export interface OBB {
  center: Pt2
  /** unit axis of the "long" direction */
  axis: Pt2
  halfLong: number
  halfShort: number
}

/**
 * Minimum-area oriented bounding box: try each edge direction of the polygon
 * (sufficient for the near-rectangular footprints we generate roofs for).
 */
export function obbOfPolygon(pts: Pt2[]): OBB {
  let best: OBB | null = null
  let bestArea = Infinity
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    const len = Math.hypot(q.x - p.x, q.y - p.y)
    if (len < 1e-9) continue
    const ux = (q.x - p.x) / len
    const uy = (q.y - p.y) / len
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity
    for (const pt of pts) {
      const u = pt.x * ux + pt.y * uy
      const v = -pt.x * uy + pt.y * ux
      minU = Math.min(minU, u); maxU = Math.max(maxU, u)
      minV = Math.min(minV, v); maxV = Math.max(maxV, v)
    }
    const area = (maxU - minU) * (maxV - minV)
    if (area < bestArea) {
      bestArea = area
      const cu = (minU + maxU) / 2
      const cv = (minV + maxV) / 2
      const halfU = (maxU - minU) / 2
      const halfV = (maxV - minV) / 2
      const center = { x: ux * cu - uy * cv, y: uy * cu + ux * cv }
      best =
        halfU >= halfV
          ? { center, axis: { x: ux, y: uy }, halfLong: halfU, halfShort: halfV }
          : { center, axis: { x: -uy, y: ux }, halfLong: halfV, halfShort: halfU }
    }
  }
  if (!best) throw new Error('degenerate polygon')
  return best
}
