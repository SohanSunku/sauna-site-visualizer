import { describe, expect, it } from 'vitest'
import { bulgeFrom3Points, circumcenter, obbOfPolygon, signedArea, tessellate } from './polyline'
import type { SketchEntity } from '../doc/schema'

const rect = (w: number, h: number, rot = 0): SketchEntity => {
  const pts = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ].map((p) => ({
    x: p.x * Math.cos(rot) - p.y * Math.sin(rot),
    y: p.x * Math.sin(rot) + p.y * Math.cos(rot),
    bulge: 0,
  }))
  return { id: 't', rev: 0, verts: pts, closed: true }
}

describe('tessellate', () => {
  it('straight closed rect keeps 4 points', () => {
    expect(tessellate(rect(10, 5))).toHaveLength(4)
  })
  it('open polyline keeps both endpoints', () => {
    const e: SketchEntity = {
      id: 'l',
      rev: 0,
      verts: [
        { x: 0, y: 0, bulge: 0 },
        { x: 5, y: 0, bulge: 0 },
      ],
      closed: false,
    }
    const pts = tessellate(e)
    expect(pts[0]).toEqual({ x: 0, y: 0 })
    expect(pts.at(-1)).toEqual({ x: 5, y: 0 })
  })
  it('bulge=1 makes a semicircle apex (DXF: CCW bows right of travel)', () => {
    // 180° CCW arc from (0,0) to (10,0): apex at (5,-5)
    const e: SketchEntity = {
      id: 'a',
      rev: 0,
      verts: [
        { x: 0, y: 0, bulge: 1 },
        { x: 10, y: 0, bulge: 0 },
      ],
      closed: false,
    }
    const pts = tessellate(e)
    const minY = Math.min(...pts.map((p) => p.y))
    expect(minY).toBeCloseTo(-5, 1)
    // and the apex sits on the chord midline
    const apex = pts.find((p) => Math.abs(p.y - minY) < 1e-6)!
    expect(apex.x).toBeCloseTo(5, 1)
  })
})

describe('obbOfPolygon', () => {
  it('axis-aligned rect', () => {
    const obb = obbOfPolygon(tessellate(rect(20, 10)))
    expect(obb.halfLong).toBeCloseTo(10)
    expect(obb.halfShort).toBeCloseTo(5)
    expect(obb.center.x).toBeCloseTo(10)
    expect(obb.center.y).toBeCloseTo(5)
  })
  it('rotated rect recovers dimensions', () => {
    const obb = obbOfPolygon(tessellate(rect(20, 10, Math.PI / 6)))
    expect(obb.halfLong).toBeCloseTo(10, 5)
    expect(obb.halfShort).toBeCloseTo(5, 5)
  })
})

describe('signedArea', () => {
  it('CCW positive', () => {
    expect(signedArea(tessellate(rect(10, 5)))).toBeCloseTo(50)
  })
})

describe('circumcenter', () => {
  it('right triangle center is hypotenuse midpoint', () => {
    const c = circumcenter({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 })!
    expect(c.x).toBeCloseTo(5)
    expect(c.y).toBeCloseTo(5)
  })
  it('collinear returns null', () => {
    expect(circumcenter({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 })).toBeNull()
  })
})

describe('bulgeFrom3Points', () => {
  it('round-trips through tessellation', () => {
    // arc from (0,0) to (10,0) passing through (5,-5): the CCW semicircle
    const bulge = bulgeFrom3Points({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: -5 })
    expect(bulge).toBeCloseTo(1, 5) // tan(pi/4)
    const pts = tessellate({
      id: 't',
      rev: 0,
      verts: [
        { x: 0, y: 0, bulge },
        { x: 10, y: 0, bulge: 0 },
      ],
      closed: false,
    })
    const minY = Math.min(...pts.map((p) => p.y))
    expect(minY).toBeCloseTo(-5, 1)
  })

  it('opposite side gives negative bulge and passes through the point', () => {
    const through = { x: 5, y: 5 }
    const bulge = bulgeFrom3Points({ x: 0, y: 0 }, { x: 10, y: 0 }, through)
    expect(bulge).toBeCloseTo(-1, 5)
    const pts = tessellate({
      id: 't',
      rev: 0,
      verts: [
        { x: 0, y: 0, bulge },
        { x: 10, y: 0, bulge: 0 },
      ],
      closed: false,
    })
    const maxY = Math.max(...pts.map((p) => p.y))
    expect(maxY).toBeCloseTo(5, 1)
  })

  it('shallow arc stays on the through-point side', () => {
    const bulge = bulgeFrom3Points({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 1 })
    const pts = tessellate({
      id: 't',
      rev: 0,
      verts: [
        { x: 0, y: 0, bulge },
        { x: 10, y: 0, bulge: 0 },
      ],
      closed: false,
    })
    const maxY = Math.max(...pts.map((p) => p.y))
    expect(maxY).toBeCloseTo(1, 1)
    expect(Math.min(...pts.map((p) => p.y))).toBeGreaterThan(-0.01)
  })

  it('collinear points give zero bulge', () => {
    expect(bulgeFrom3Points({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 0 })).toBe(0)
  })
})
