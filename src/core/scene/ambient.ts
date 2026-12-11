import * as THREE from 'three'
import { palette } from './palette'
import { makeConifer, makeOak, makePalm, makeRock, makeShrub, mulberry32, windify } from '../props/generators'
import type { Quality } from './environment'
import type { EnvSettings } from '../doc/schema'

export type Biome = NonNullable<EnvSettings['biome']>

/**
 * Ambient surroundings: a natural forested ring outside the working area and
 * wind-blown grass tufts on the ground. Not part of the document — pure set
 * dressing, shown only in 3D/present modes.
 */

const INNER_R = 100 // keep clear of the site itself
const OUTER_R = 460

export function buildForest(quality: Quality, biome: Biome = 'forest'): THREE.Group {
  const g = new THREE.Group()
  g.name = 'forest'
  const rnd = mulberry32(1234)
  const count = quality === 'full' ? 110 : 48

  for (let i = 0; i < count; i++) {
    const ang = rnd() * Math.PI * 2
    const r = INNER_R + (OUTER_R - INNER_R) * Math.sqrt(rnd())
    const kind = rnd()
    let tree: THREE.Group
    if (biome === 'tropical') {
      // coastal hammock: palms over broadleaf canopy, no conifers at all
      if (kind < 0.55) tree = makePalm(i * 31 + 7)
      else if (kind < 0.88) tree = makeOak(i * 17 + 11)
      else tree = makeShrub(i * 23 + 5)
    } else if (kind < 0.5) tree = makeConifer(i * 31 + 7, { height: 22 + rnd() * 14, lean: 0.05, redwood: false })
    else if (kind < 0.78) tree = makeConifer(i * 53 + 3, { height: 38 + rnd() * 18, lean: 0.02, redwood: true })
    else if (kind < 0.9) tree = makeOak(i * 17 + 11)
    else tree = makeShrub(i * 23 + 5)
    tree.position.set(Math.cos(ang) * r, 0, Math.sin(ang) * r)
    tree.rotation.y = rnd() * Math.PI * 2
    const s = 0.8 + rnd() * 0.5
    tree.scale.setScalar(s)
    if (quality === 'lite') {
      tree.traverse((o) => {
        if (o instanceof THREE.Mesh) o.castShadow = false
      })
    }
    g.add(tree)
  }

  // a few rocks scattered through the treeline
  for (let i = 0; i < (quality === 'full' ? 14 : 6); i++) {
    const ang = rnd() * Math.PI * 2
    const r = INNER_R + (OUTER_R - INNER_R) * rnd()
    const rock = makeRock(i * 41 + 2)
    rock.position.set(Math.cos(ang) * r, 0, Math.sin(ang) * r)
    rock.scale.setScalar(1 + rnd() * 1.5)
    g.add(rock)
  }
  return g
}

/** instanced grass tufts, swaying with the shared wind uniform */
export function buildGrass(quality: Quality): THREE.InstancedMesh {
  const rnd = mulberry32(99)
  const count = quality === 'full' ? 2600 : 900

  // a tuft: three crossed blades (triangles), windW 1 at the tips
  const blade = (ang: number, lean: number) => {
    const h = 1
    const w = 0.09
    const geo = new THREE.BufferGeometry()
    const dx = Math.cos(ang)
    const dz = Math.sin(ang)
    geo.setFromPoints([
      new THREE.Vector3(-dz * w, 0, dx * w),
      new THREE.Vector3(dz * w, 0, -dx * w),
      new THREE.Vector3(dx * lean, h, dz * lean),
    ])
    geo.setAttribute('windW', new THREE.BufferAttribute(new Float32Array([0, 0, 1]), 1))
    geo.computeVertexNormals()
    return geo
  }
  const parts: THREE.BufferGeometry[] = []
  for (let b = 0; b < 3; b++) parts.push(blade((b / 3) * Math.PI * 2 + 0.4, 0.25))
  const tuft = mergeGeoms(parts)

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.grass),
    roughness: 1,
    side: THREE.DoubleSide,
  })
  mat.userData.shared = true
  windify(mat)

  const mesh = new THREE.InstancedMesh(tuft, mat, count)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const colA = new THREE.Color(palette.grass)
  const colB = new THREE.Color('#9cbf68')
  const c = new THREE.Color()
  const inner = 92
  const outer = 340
  for (let i = 0; i < count; i++) {
    const ang = rnd() * Math.PI * 2
    const r = inner + (outer - inner) * Math.sqrt(rnd())
    q.setFromAxisAngle(up, rnd() * Math.PI * 2)
    const s = 0.7 + rnd() * 0.9
    m.compose(
      new THREE.Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r),
      q,
      new THREE.Vector3(s, s * (0.8 + rnd() * 0.7), s),
    )
    mesh.setMatrixAt(i, m)
    mesh.setColorAt(i, c.lerpColors(colA, colB, rnd()))
  }
  mesh.receiveShadow = true
  mesh.name = 'grass'
  return mesh
}

function mergeGeoms(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // tiny local merge (positions + windW only) to avoid importing utils here
  let total = 0
  for (const g of geos) total += g.attributes.position.count
  const pos = new Float32Array(total * 3)
  const nrm = new Float32Array(total * 3)
  const wind = new Float32Array(total)
  let o = 0
  for (const g of geos) {
    pos.set(g.attributes.position.array as Float32Array, o * 3)
    nrm.set(g.attributes.normal.array as Float32Array, o * 3)
    wind.set(g.attributes.windW.array as Float32Array, o)
    o += g.attributes.position.count
    g.dispose()
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
  out.setAttribute('windW', new THREE.BufferAttribute(wind, 1))
  return out
}
