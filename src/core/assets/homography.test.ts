import { describe, expect, it } from 'vitest'
import { applyHomography, computeHomography } from './homography'

describe('computeHomography', () => {
  it('identity for matching squares', () => {
    const sq = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ]
    const H = computeHomography(sq, sq)
    for (const p of [{ x: 0.3, y: 0.7 }, { x: 0.9, y: 0.1 }]) {
      const q = applyHomography(H, p)
      expect(q.x).toBeCloseTo(p.x, 6)
      expect(q.y).toBeCloseTo(p.y, 6)
    }
  })

  it('maps unit square onto a keystoned quad', () => {
    const dst = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ]
    // a plausible photographed-sheet quad
    const src = [
      { x: 0.12, y: 0.08 },
      { x: 0.91, y: 0.15 },
      { x: 0.85, y: 0.93 },
      { x: 0.05, y: 0.82 },
    ]
    const H = computeHomography(dst, src)
    dst.forEach((d, i) => {
      const q = applyHomography(H, d)
      expect(q.x).toBeCloseTo(src[i].x, 6)
      expect(q.y).toBeCloseTo(src[i].y, 6)
    })
    // interior points stay inside the quad
    const mid = applyHomography(H, { x: 0.5, y: 0.5 })
    expect(mid.x).toBeGreaterThan(0.05)
    expect(mid.x).toBeLessThan(0.91)
    expect(mid.y).toBeGreaterThan(0.08)
    expect(mid.y).toBeLessThan(0.93)
  })

  it('rejects degenerate corners', () => {
    const dst = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ]
    const src = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ]
    expect(() => computeHomography(dst, src)).toThrow()
  })
})
