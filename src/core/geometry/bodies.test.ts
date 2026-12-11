import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { buildBody } from './bodies'
import type { Body, SketchEntity } from '../doc/schema'

const square: SketchEntity = {
  id: 'r',
  rev: 0,
  closed: true,
  verts: [
    { x: 0, y: 0, bulge: 0 },
    { x: 10, y: 0, bulge: 0 },
    { x: 10, y: 8, bulge: 0 },
    { x: 0, y: 8, bulge: 0 },
  ],
}

const houseBody = (extra: Partial<Extract<Body, { kind: 'house' }>> = {}): Body => ({
  kind: 'house',
  id: 'b',
  rev: 0,
  regionId: 'r',
  wallHeightFt: 10,
  wallColor: '#ffffff',
  roof: { type: 'flat', pitch: 0, overhangFt: 2, ridgeAxis: 'long', color: '#333333' },
  ...extra,
})

function meshes(obj: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = []
  obj.traverse((o) => {
    if (o instanceof THREE.Mesh) out.push(o)
  })
  return out
}

describe('house bodies', () => {
  it('builds a solid mass when no edge is glazed or open', () => {
    const all = meshes(buildBody(houseBody(), square)!)
    expect(all.length).toBeGreaterThan(0)
    expect(all.some((m) => Array.isArray(m.material))).toBe(true) // roof: soffit/top/fascia
    expect(all.some((m) => m.material instanceof THREE.MeshPhysicalMaterial)).toBe(false)
  })

  it('switches to framed walls with a glass pane on a glazed edge', () => {
    const all = meshes(buildBody(houseBody({ glassEdges: [0] }), square)!)
    const panes = all.filter((m) => m.material instanceof THREE.MeshPhysicalMaterial)
    expect(panes).toHaveLength(1)
    expect(panes[0].castShadow).toBe(false)
  })

  it('leaves open edges without a pane', () => {
    const all = meshes(buildBody(houseBody({ openEdges: [1, 2] }), square)!)
    expect(all.filter((m) => m.material instanceof THREE.MeshPhysicalMaterial)).toHaveLength(0)
  })

  it('punches glazed openings into a solid wall', () => {
    const obj = buildBody(houseBody({ windows: { sillFt: 3, headFt: 8, widthFt: 4, spacingFt: 2 } }), square)!
    const panes = meshes(obj).filter((m) => m.material instanceof THREE.MeshPhysicalMaterial)
    // 10 ft and 8 ft walls at a 6 ft pitch: openings on every edge, none spanning it
    expect(panes.length).toBeGreaterThanOrEqual(4)
    for (const p of panes) {
      const box = new THREE.Box3().setFromObject(p)
      expect(box.min.y).toBeGreaterThan(2.5)
      expect(box.max.y).toBeLessThan(8.5)
    }
  })

  it('lifts the whole volume to its floor level', () => {
    const obj = buildBody(houseBody({ baseElevationFt: 12 }), square)!
    expect(obj.position.y).toBe(12)
  })

  it('omits the roof entirely for roof type none', () => {
    const withRoof = meshes(buildBody(houseBody(), square)!).length
    const noRoof = meshes(
      buildBody(houseBody({ roof: { type: 'none', pitch: 0, overhangFt: 0, ridgeAxis: 'long', color: '#333' } }), square)!,
    ).length
    expect(noRoof).toBeLessThan(withRoof)
    expect(noRoof).toBeGreaterThan(0)
  })
})
