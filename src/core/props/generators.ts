import * as THREE from 'three'
import { palette } from '../scene/palette'
import { globalTime, globalWind } from '../scene/uniforms'

/**
 * Procedural prop generators — seeded, low-poly, flat-shaded, palette-locked.
 * Foliage vertices carry a `windW` attribute (0 trunk -> 1 canopy tip) that the
 * wind vertex shader displaces. Geometries/materials are shared via the cache
 * in catalog.ts — never disposed per instance.
 */

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const matCache = new Map<string, THREE.MeshStandardMaterial>()

export function propMat(color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  const key = color + JSON.stringify(opts)
  let m = matCache.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness: 0.95,
      metalness: 0,
      flatShading: true,
      ...opts,
    })
    m.userData.shared = true
    windify(m)
    matCache.set(key, m)
  }
  return m
}

/**
 * Wind sway: vertex displacement weighted by the geometry's windW attribute
 * (0 on trunks/hardscape, so one shared shader serves every prop material).
 */
export function windify(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = globalTime
    shader.uniforms.uWind = globalWind
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute float windW;
         uniform float uTime;
         uniform float uWind;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         {
           vec4 wpos = modelMatrix * vec4(position, 1.0);
           float sway = sin(uTime * 1.3 + wpos.x * 0.15 + wpos.z * 0.11)
                      + 0.5 * sin(uTime * 2.7 + wpos.z * 0.23);
           transformed.x += windW * uWind * 0.35 * sway;
           transformed.z += windW * uWind * 0.25 * sin(uTime * 1.1 + wpos.x * 0.19);
         }`,
      )
  }
}

/** stamp a windW attribute: weight rises with height above `base`, 0 below */
function windWeights(geo: THREE.BufferGeometry, base: number, top: number, max = 1) {
  const pos = geo.attributes.position
  const w = new Float32Array(pos.count)
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    w[i] = y <= base ? 0 : Math.min(1, ((y - base) / Math.max(0.001, top - base)) ** 1.5) * max
  }
  geo.setAttribute('windW', new THREE.BufferAttribute(w, 1))
}

function zeroWind(geo: THREE.BufferGeometry) {
  geo.setAttribute('windW', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count), 1))
}

const shadowed = (m: THREE.Mesh) => {
  m.castShadow = true
  m.receiveShadow = true
  return m
}

// ---------------------------------------------------------------- trees

export function makeConifer(seed: number, opts = { height: 24, lean: 0.03, redwood: false }): THREE.Group {
  const rnd = mulberry32(seed)
  const g = new THREE.Group()
  const h = opts.height * (0.85 + rnd() * 0.35)
  const trunkH = h * (opts.redwood ? 0.32 : 0.22)
  const trunkR = h * 0.016 + 0.15

  const trunkGeo = new THREE.CylinderGeometry(trunkR * 0.7, trunkR, trunkH, 6)
  trunkGeo.translate(0, trunkH / 2, 0)
  zeroWind(trunkGeo)
  g.add(shadowed(new THREE.Mesh(trunkGeo, propMat(palette.trunk))))

  const tiers = opts.redwood ? 5 : 3 + Math.floor(rnd() * 2)
  const canopyBase = trunkH * 0.6
  const canopyTop = h
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers
    const tierBottom = canopyBase + (canopyTop - canopyBase) * t * 0.85
    const tierH = ((canopyTop - canopyBase) / tiers) * 1.65
    const r = (1 - t * 0.75) * h * (opts.redwood ? 0.14 : 0.2) * (0.9 + rnd() * 0.25)
    const cone = new THREE.ConeGeometry(r, tierH, 7)
    cone.translate((rnd() - 0.5) * r * 0.25, tierBottom + tierH / 2, (rnd() - 0.5) * r * 0.25)
    windWeights(cone, canopyBase, canopyTop, 0.6 + t * 0.4)
    const col = i % 2 === 0 ? palette.conifer : palette.coniferDark
    g.add(shadowed(new THREE.Mesh(cone, propMat(col))))
  }
  g.rotation.z = (rnd() - 0.5) * opts.lean * 2
  g.rotation.x = (rnd() - 0.5) * opts.lean * 2
  return g
}

export function makeOak(seed: number): THREE.Group {
  const rnd = mulberry32(seed)
  const g = new THREE.Group()
  const h = 14 + rnd() * 6
  const trunkH = h * 0.4
  const trunkGeo = new THREE.CylinderGeometry(0.35, 0.55, trunkH, 6)
  trunkGeo.translate(0, trunkH / 2, 0)
  zeroWind(trunkGeo)
  g.add(shadowed(new THREE.Mesh(trunkGeo, propMat(palette.trunk))))

  const blobs = 3 + Math.floor(rnd() * 3)
  for (let i = 0; i < blobs; i++) {
    const r = h * 0.22 * (0.8 + rnd() * 0.5)
    const blob = new THREE.IcosahedronGeometry(r, 1)
    blob.scale(1, 0.75 + rnd() * 0.2, 1)
    const ang = rnd() * Math.PI * 2
    const dist = rnd() * h * 0.18
    blob.translate(Math.cos(ang) * dist, trunkH + h * 0.28 + (rnd() - 0.3) * h * 0.15, Math.sin(ang) * dist)
    windWeights(blob, trunkH * 0.8, h, 0.55)
    g.add(shadowed(new THREE.Mesh(blob, propMat(i % 2 ? palette.oakGreen : palette.shrub))))
  }
  return g
}

export function makeShrub(seed: number): THREE.Group {
  const rnd = mulberry32(seed)
  const g = new THREE.Group()
  const blobs = 2 + Math.floor(rnd() * 3)
  for (let i = 0; i < blobs; i++) {
    const r = 1.4 + rnd() * 1.6
    const blob = new THREE.IcosahedronGeometry(r, 1)
    blob.scale(1, 0.7 + rnd() * 0.25, 1)
    const ang = rnd() * Math.PI * 2
    blob.translate(Math.cos(ang) * rnd() * 1.6, r * 0.55, Math.sin(ang) * rnd() * 1.6)
    windWeights(blob, 0.3, r * 2, 0.35)
    g.add(shadowed(new THREE.Mesh(blob, propMat(i % 2 ? palette.shrub : palette.oakGreen))))
  }
  return g
}

/**
 * Coconut palm: leaning segmented trunk with a crown of drooping fronds.
 * Fronds get full wind weight, so they are the part that moves.
 */
export function makePalm(seed: number): THREE.Group {
  const g = new THREE.Group()
  const rnd = mulberry32(seed)
  const h = 22 + rnd() * 16
  const lean = (rnd() - 0.5) * 0.5
  const leanDir = rnd() * Math.PI * 2

  // trunk as stacked tapered segments following a gentle arc
  const segs = 8
  let x = 0
  let z = 0
  for (let i = 0; i < segs; i++) {
    const t = i / segs
    const segH = h / segs
    const r = 0.62 * (1 - t * 0.45)
    const geo = new THREE.CylinderGeometry(r * 0.92, r, segH * 1.05, 7)
    const bend = lean * (t * t) * h * 0.16
    x += Math.cos(leanDir) * bend * 0.12
    z += Math.sin(leanDir) * bend * 0.12
    geo.translate(x, t * h + segH / 2, z)
    zeroWind(geo)
    g.add(shadowed(new THREE.Mesh(geo, propMat(i % 2 ? palette.palmTrunk : palette.trunk))))
  }

  // Fronds: each is a chain of short segments that bends progressively downward,
  // so the crown arches instead of reading as a flat star from above.
  const fronds = 9 + Math.floor(rnd() * 4)
  for (let i = 0; i < fronds; i++) {
    const ang = (i / fronds) * Math.PI * 2 + rnd() * 0.25
    const len = 8 + rnd() * 3
    const droop = 0.55 + rnd() * 0.5
    const segs = 4
    const mat = propMat(i % 2 ? palette.palmFrond : palette.palmFrondDark)
    // start pitched slightly up from horizontal, curve down along the length
    let pitch = -0.35
    let px = 0
    let py = 0
    for (let s = 0; s < segs; s++) {
      const t = s / segs
      const segLen = (len / segs) * (1 - t * 0.15)
      const halfW = 1.15 * (1 - t * 0.75) + 0.12
      // tapered ribbon: flattened cylinder, wide at the segment's base
      const blade = new THREE.CylinderGeometry(halfW * 0.55, halfW, segLen, 3)
      blade.scale(1, 1, 0.3) // thin across, so it reads as a leaf not a branch
      blade.translate(0, segLen / 2, 0)
      // +y -> outward (+z) tilted down by `pitch`, then swung around the trunk
      blade.rotateX(Math.PI / 2 + pitch)
      blade.translate(0, py, px)
      blade.rotateY(ang)
      blade.translate(x, h + 0.6, z)
      windWeights(blade, h * 0.85, h + 3, 0.5 + t * 0.8)
      g.add(shadowed(new THREE.Mesh(blade, mat)))
      // advance along the frond's own direction, then steepen the droop
      px += Math.cos(pitch) * segLen
      py -= Math.sin(pitch) * segLen
      pitch += droop * 0.42
    }
  }

  // coconut cluster at the crown
  const nuts = new THREE.IcosahedronGeometry(0.8, 0)
  nuts.translate(x, h - 0.2, z)
  zeroWind(nuts)
  g.add(shadowed(new THREE.Mesh(nuts, propMat('#6d5a3a'))))
  return g
}

// ---------------------------------------------------------------- hardscape

export function makeRock(seed: number): THREE.Group {
  const rnd = mulberry32(seed)
  const g = new THREE.Group()
  const r = 0.8 + rnd() * 1.4
  const rock = new THREE.IcosahedronGeometry(r, 1)
  const pos = rock.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const s = 0.75 + rnd() * 0.5
    pos.setXYZ(i, pos.getX(i) * s, pos.getY(i) * (0.55 + rnd() * 0.25), pos.getZ(i) * s)
  }
  rock.computeVertexNormals()
  rock.translate(0, r * 0.4, 0)
  zeroWind(rock)
  g.add(shadowed(new THREE.Mesh(rock, propMat('#8f8a80'))))
  return g
}

export function makeWaterTank(_seed: number): THREE.Group {
  const g = new THREE.Group()
  // 2500 gal poly tank, like the site photos: ~7.5' dia x 5.5' wall + domed top
  const r = 3.75
  const wallH = 5.5
  const body = new THREE.CylinderGeometry(r, r, wallH, 20)
  body.translate(0, wallH / 2, 0)
  const dome = new THREE.SphereGeometry(r, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2)
  dome.scale(1, 0.45, 1)
  dome.translate(0, wallH, 0)
  const mat = propMat('#2e3d33', { flatShading: false, roughness: 0.7 })
  for (const geo of [body, dome]) {
    zeroWind(geo)
    g.add(shadowed(new THREE.Mesh(geo, mat)))
  }
  return g
}

/** poolside sun lounger: white cushion on a low teak frame, back raised */
export function makeLounger(_seed: number): THREE.Group {
  const g = new THREE.Group()
  const frame = propMat(palette.teak, { flatShading: false })
  const cushion = propMat('#efece4', { flatShading: false, roughness: 0.85 })

  const seat = new THREE.BoxGeometry(2.4, 0.35, 4.2)
  seat.translate(0, 1.35, 0.5)
  zeroWind(seat)
  g.add(shadowed(new THREE.Mesh(seat, cushion)))

  const back = new THREE.BoxGeometry(2.4, 0.32, 2.4)
  back.rotateX(-0.75)
  back.translate(0, 2.05, -2.0)
  zeroWind(back)
  g.add(shadowed(new THREE.Mesh(back, cushion)))

  for (const [x, z] of [
    [-1.1, -1.3],
    [1.1, -1.3],
    [-1.1, 2.2],
    [1.1, 2.2],
  ] as const) {
    const leg = new THREE.BoxGeometry(0.18, 1.2, 0.18)
    leg.translate(x, 0.6, z)
    zeroWind(leg)
    g.add(shadowed(new THREE.Mesh(leg, frame)))
  }
  const rail = new THREE.BoxGeometry(2.5, 0.16, 0.16)
  for (const z of [-1.3, 2.2]) {
    const r = rail.clone()
    r.translate(0, 1.15, z)
    zeroWind(r)
    g.add(shadowed(new THREE.Mesh(r, frame)))
  }
  rail.dispose()
  return g
}

/** sunken fire pit: stone rim over a dark bed with a low flame cone */
export function makeFirePit(_seed: number): THREE.Group {
  const g = new THREE.Group()
  const rim = new THREE.CylinderGeometry(3.2, 3.4, 1.1, 16)
  rim.translate(0, 0.55, 0)
  zeroWind(rim)
  g.add(shadowed(new THREE.Mesh(rim, propMat(palette.stone, { flatShading: false }))))

  const bed = new THREE.CylinderGeometry(2.7, 2.7, 0.2, 16)
  bed.translate(0, 1.05, 0)
  zeroWind(bed)
  g.add(shadowed(new THREE.Mesh(bed, propMat('#3a352f'))))

  const flame = new THREE.ConeGeometry(1.1, 2.2, 6)
  flame.translate(0, 2.1, 0)
  windWeights(flame, 1.1, 3.2, 0.5)
  const fire = new THREE.Mesh(
    flame,
    propMat(palette.accent, { emissive: new THREE.Color(palette.accent), emissiveIntensity: 0.9 }),
  )
  g.add(fire)
  return g
}

export function makeBench(_seed: number): THREE.Group {
  const g = new THREE.Group()
  const wood = propMat(palette.weatheredDeck, { flatShading: false })
  const seatH = 1.4
  for (const [w, h, d, x, y, z] of [
    [4.5, 0.15, 1.4, 0, seatH, 0], // seat
    [4.5, 1.3, 0.12, 0, seatH + 0.85, -0.62], // back
    [0.15, seatH, 1.3, -2, seatH / 2, 0], // legs
    [0.15, seatH, 1.3, 2, seatH / 2, 0],
  ] as const) {
    const geo = new THREE.BoxGeometry(w, h, d)
    geo.translate(x, y, z)
    zeroWind(geo)
    g.add(shadowed(new THREE.Mesh(geo, wood)))
  }
  return g
}
