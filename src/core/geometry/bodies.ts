import * as THREE from 'three'
import polygonClipping from 'polygon-clipping'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Body, Pt2, SketchEntity } from '../doc/schema'
import { palette } from '../scene/palette'
import { paverMap, plankMap, stuccoMap } from '../scene/textures'
import { globalInteriorGlow } from '../scene/uniforms'
import { makeWaterMaterial } from '../fx/water'
import { obbOfPolygon, signedArea, tessellate, toShape, type OBB } from './polyline'

/**
 * Region -> mesh builders. Doc 2D (x, y) maps to world (x, elevation, -y):
 * shapes are built in doc coords and rotated so extrusion depth becomes
 * world-up (rotateX(-PI/2) maps shape +y to world -z, +z to +y).
 */

export function std(color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.9, metalness: 0, ...opts })
}

/** wall material: stucco mottle over the body color, lifted slightly by the sky IBL */
function wallMaterial(color: string) {
  return std(color, { map: stuccoMap(8), roughness: 0.85, envMapIntensity: 0.6 })
}

function extrudeRegion(entity: SketchEntity, depth: number, material: THREE.Material): THREE.Mesh {
  const shape = toShape(entity)
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false })
  geo.rotateX(-Math.PI / 2)
  const mesh = new THREE.Mesh(geo, material)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

export function buildBody(body: Body, region: SketchEntity | undefined): THREE.Object3D | null {
  if (!region) return null
  switch (body.kind) {
    case 'house':
      return buildHouse(body, region)
    case 'deck':
      return buildDeck(body, region)
    case 'terrain':
      return buildTerrain(body, region)
    case 'path':
      return buildPath(body, region)
  }
}

// ---------------------------------------------------------------- house

function buildHouse(body: Extract<Body, { kind: 'house' }>, region: SketchEntity): THREE.Object3D {
  const g = new THREE.Group()
  const pts = tessellate(region)
  const base = body.baseElevationFt ?? 0
  // solid mass by default; glazing, openings, windows or battens all need
  // per-edge walls, since each is a treatment of an individual wall face
  const framed =
    (body.glassEdges?.length ?? 0) > 0 ||
    (body.openEdges?.length ?? 0) > 0 ||
    !!body.windows ||
    body.cladding === 'batten'

  if (framed) g.add(buildFramedWalls(body, region, pts))
  else g.add(extrudeRegion(region, body.wallHeightFt, wallMaterial(body.wallColor)))

  const roof = buildRoof(body, obbOfPolygon(pts))
  if (roof) g.add(roof)

  // everything above is built relative to this volume's own floor
  g.position.y = base
  return g
}

// ------------------------------------------------- glazed / open walls

const WALL_T = 0.55 // exterior wall thickness, ft
const FRAME_T = 0.3 // mullion + post section
const MULLION_SPACING = 4.5

/** edge index -> treatment, from the body's glass/open edge lists (modulo the ring) */
function edgeKinds(body: Extract<Body, { kind: 'house' }>, n: number): ('solid' | 'glass' | 'open')[] {
  const kinds: ('solid' | 'glass' | 'open')[] = new Array(n).fill('solid')
  const wrap = (i: number) => ((i % n) + n) % n
  for (const i of body.glassEdges ?? []) kinds[wrap(i)] = 'glass'
  for (const i of body.openEdges ?? []) kinds[wrap(i)] = 'open'
  return kinds
}

/**
 * Per-edge walls: solid edges get a stucco box, glazed edges a tinted pane in a
 * dark frame, open edges just posts and a header (lanai). The building becomes
 * hollow, so a floor slab goes in under it.
 */
function buildFramedWalls(
  body: Extract<Body, { kind: 'house' }>,
  region: SketchEntity,
  pts: Pt2[],
): THREE.Group {
  const g = new THREE.Group()
  const h = body.wallHeightFt
  const kinds = edgeKinds(body, pts.length)
  const wallMat = wallMaterial(body.wallColor)
  const frameMat = std(body.frameColor ?? palette.frameDark, { roughness: 0.45, envMapIntensity: 1.2 })
  const glassMat = makeGlassMaterial(body.glassColor ?? palette.glass)
  const glowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ffd9a3'),
    transparent: true,
    opacity: 0.5 * globalInteriorGlow.value,
    depthWrite: false,
  })

  // Floor slab, which also hides the open underside of the hollow shell. On a
  // raised volume it is thicker and wood-faced: its underside is the ceiling of
  // whatever sits below (the loggia soffit in the reference renderings).
  const raised = (body.baseElevationFt ?? 0) > 0.5
  const slabT = raised ? 1.1 : 0.3
  const slabMat = raised
    ? std(body.roof.soffitColor ?? palette.soffit, { roughness: 0.8, map: plankMap(3) })
    : std(palette.stone, { roughness: 1 })
  const slab = extrudeRegion(region, slabT, slabMat)
  slab.position.y = -slabT + 0.02
  g.add(slab)

  // interior is to the left of travel for a CCW ring, right for CW
  const inward = signedArea(pts) >= 0 ? 1 : -1

  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (len < 0.2) continue
    const angDoc = Math.atan2(b.y - a.y, b.x - a.x)
    const nx = (-(b.y - a.y) / len) * inward
    const ny = ((b.x - a.x) / len) * inward
    const kind = kinds[i]

    // place a box of size (len x hy x depth) centered `off` ft inside the edge line
    const place = (mat: THREE.Material, w: number, hy: number, depth: number, off: number, cy: number, t = 0.5) => {
      const mx = a.x + (b.x - a.x) * t + nx * off
      const my = a.y + (b.y - a.y) * t + ny * off
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, hy, depth), mat)
      box.position.set(mx, cy, -my)
      box.rotation.y = angDoc
      box.castShadow = mat !== glassMat
      box.receiveShadow = true
      g.add(box)
      return box
    }

    if (kind === 'solid') {
      const win = windowSpecFor(body, i)
      if (win) buildPunchedWall(place, win, len, h, glassMat, wallMat, frameMat, glowMat)
      else place(wallMat, len, h, WALL_T, WALL_T / 2, h / 2)
      if (body.cladding === 'batten') {
        g.add(buildBattens(a, b, nx, ny, angDoc, len, h))
      }
      continue
    }

    // warm interior surface seen through the opening — invisible by day
    const glow = place(glowMat, len - FRAME_T, h - 0.8, 0.04, WALL_T + 0.5, h / 2 - 0.1)
    glow.castShadow = false
    glow.receiveShadow = false
    glow.userData.interiorGlow = true

    // corner posts (both glass and open edges) + header beam
    for (const t of [0, 1]) {
      place(frameMat, FRAME_T, h, FRAME_T, FRAME_T / 2, h / 2, t)
    }
    place(frameMat, len, 0.45, FRAME_T, FRAME_T / 2, h - 0.22)

    if (kind === 'open') continue

    // sill + evenly spaced vertical mullions, then the pane behind them
    place(frameMat, len, 0.3, FRAME_T, FRAME_T / 2, 0.15)
    const bays = Math.max(1, Math.round(len / MULLION_SPACING))
    for (let k = 1; k < bays; k++) {
      place(frameMat, FRAME_T, h, FRAME_T, FRAME_T / 2, h / 2, k / bays)
    }
    place(glassMat, len - FRAME_T, h - 0.7, 0.06, FRAME_T / 2, h / 2 - 0.1)
  }

  // one warm lamp inside, so light spills out through the openings at dusk
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length
  const lamp = new THREE.PointLight(new THREE.Color('#ffcb92'), 0, 60, 2)
  lamp.userData.baseIntensity = 85
  lamp.intensity = 85 * globalInteriorGlow.value
  lamp.position.set(cx, h * 0.55, -cy)
  g.add(lamp)
  return g
}

type PlaceFn = (
  mat: THREE.Material,
  w: number,
  hy: number,
  depth: number,
  off: number,
  cy: number,
  t?: number,
) => THREE.Mesh

/** the window band that applies to edge `i`, if any */
function windowSpecFor(body: Extract<Body, { kind: 'house' }>, i: number) {
  const w = body.windows
  if (!w) return null
  if (w.edges && !w.edges.includes(i)) return null
  return w
}

/**
 * A solid wall with a row of openings: a sill band, a head band, piers between
 * the bays, and glazing in each bay. Bays are centered on the wall, so a run of
 * them reads as deliberate rather than truncated at one end.
 */
function buildPunchedWall(
  place: PlaceFn,
  win: NonNullable<Extract<Body, { kind: 'house' }>['windows']>,
  len: number,
  h: number,
  glassMat: THREE.Material,
  wallMat: THREE.Material,
  frameMat: THREE.Material,
  glowMat: THREE.Material,
) {
  const sill = Math.max(0.3, win.sillFt)
  const head = Math.min(win.headFt, h - 0.3)
  const openH = head - sill
  const unit = win.widthFt + win.spacingFt
  const bays = Math.floor((len - win.spacingFt) / unit)
  if (openH < 0.5 || bays < 1) {
    place(wallMat, len, h, WALL_T, WALL_T / 2, h / 2)
    return
  }

  const used = bays * win.widthFt + (bays + 1) * win.spacingFt
  const margin = (len - used) / 2
  const spans: [number, number][] = [] // [start, end] of each opening, in ft along the edge
  for (let j = 0; j < bays; j++) {
    const s = margin + (j + 1) * win.spacingFt + j * win.widthFt
    spans.push([s, s + win.widthFt])
  }

  // bands above and below the openings run the full wall
  place(wallMat, len, sill, WALL_T, WALL_T / 2, sill / 2)
  place(wallMat, len, h - head, WALL_T, WALL_T / 2, (h + head) / 2)

  // piers fill everything between the openings (and the two ends)
  let cursor = 0
  for (const [s, e] of [...spans, [len, len] as [number, number]]) {
    const w = s - cursor
    if (w > 0.02) place(wallMat, w, openH, WALL_T, WALL_T / 2, sill + openH / 2, (cursor + w / 2) / len)
    cursor = e
  }

  // glazing, a slim frame around it, and the warm interior behind
  for (const [s, e] of spans) {
    const t = (s + e) / 2 / len
    const w = e - s
    const glow = place(glowMat, w - 0.1, openH - 0.1, 0.04, WALL_T + 0.4, sill + openH / 2, t)
    glow.castShadow = false
    glow.receiveShadow = false
    glow.userData.interiorGlow = true
    place(glassMat, w - 0.12, openH - 0.12, 0.05, WALL_T / 2, sill + openH / 2, t)
    const fr = FRAME_T * 0.65
    place(frameMat, w, fr, WALL_T * 0.8, WALL_T / 2, sill + fr / 2, t)
    place(frameMat, w, fr, WALL_T * 0.8, WALL_T / 2, head - fr / 2, t)
    for (const edge of [s, e]) {
      place(frameMat, fr, openH, WALL_T * 0.8, WALL_T / 2, sill + openH / 2, edge / len)
    }
  }
}

const BATTEN_W = 0.34
const BATTEN_GAP = 0.22
const BATTEN_D = 0.14

/**
 * Vertical wood battens over a wall face, merged into one mesh — a 40 ft wall
 * is ~70 slats, which is a lot of draw calls otherwise.
 */
function buildBattens(
  a: Pt2,
  b: Pt2,
  nx: number,
  ny: number,
  angDoc: number,
  len: number,
  h: number,
): THREE.Mesh {
  const geos: THREE.BufferGeometry[] = []
  const pitch = BATTEN_W + BATTEN_GAP
  const count = Math.max(1, Math.floor(len / pitch))
  const margin = (len - (count - 1) * pitch) / 2
  for (let k = 0; k < count; k++) {
    const t = (margin + k * pitch) / len
    const geo = new THREE.BoxGeometry(BATTEN_W, h - 0.1, BATTEN_D)
    geo.rotateY(angDoc)
    // sit just proud of the wall face (the wall is inset from the edge line)
    geo.translate(
      a.x + (b.x - a.x) * t - nx * BATTEN_D * 0.4,
      h / 2,
      -(a.y + (b.y - a.y) * t - ny * BATTEN_D * 0.4),
    )
    geos.push(geo)
  }
  const merged = mergeGeometries(geos)
  geos.forEach((x) => x.dispose())
  const mesh = new THREE.Mesh(merged, std(palette.teak, { roughness: 0.75, envMapIntensity: 0.6 }))
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

function makeGlassMaterial(color: string): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color),
    transparent: true,
    opacity: 0.34,
    roughness: 0.06,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    // glass is only convincing when it reflects the sky IBL
    envMapIntensity: 2.2,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
}

function buildRoof(body: Extract<Body, { kind: 'house' }>, obb: OBB): THREE.Object3D | null {
  const { roof, wallHeightFt } = body
  if (roof.type === 'none') return null
  const over = roof.overhangFt
  // ridge runs along the OBB long axis unless flipped
  const alongLong = roof.ridgeAxis === 'long'
  const ridgeAxis = alongLong ? obb.axis : { x: -obb.axis.y, y: obb.axis.x }
  const halfRidge = (alongLong ? obb.halfLong : obb.halfShort) + over
  const halfRun = (alongLong ? obb.halfShort : obb.halfLong) + over
  const rise = (roof.pitch / 12) * halfRun

  // [soffit (underside), top surface, fascia (edge band)] — deep overhangs read
  // as wood soffits in the reference renderings, so the underside gets its own color
  const roofMats = [
    std(roof.soffitColor ?? roof.color, { side: THREE.DoubleSide, roughness: 0.8, map: plankMap(3) }),
    std(roof.color, { side: THREE.DoubleSide, roughness: 0.55, envMapIntensity: 0.9 }),
    std(roof.fasciaColor ?? roof.color, { side: THREE.DoubleSide, roughness: 0.6 }),
  ]
  const base = wallHeightFt
  const thick = 0.35 // visual roof slab thickness

  // local frame: u along ridge, v across
  const u = new THREE.Vector3(ridgeAxis.x, 0, -ridgeAxis.y)
  const v = new THREE.Vector3(-ridgeAxis.y, 0, -ridgeAxis.x)
  const c = new THREE.Vector3(obb.center.x, 0, -obb.center.y)
  const P = (du: number, dv: number, h: number) =>
    c.clone().addScaledVector(u, du).addScaledVector(v, dv).setY(h)

  const g = new THREE.Group()

  if (roof.type === 'flat') {
    const geo = boxFromCorners(P(-halfRidge, -halfRun, base), u, v, halfRidge * 2, halfRun * 2, thick)
    // box UVs run 0..1 per face; rescale to feet so the soffit planks tile at size
    scaleUv(geo, halfRidge * 2, halfRun * 2)
    // BoxGeometry group order: +x, -x, +y (top), -y (soffit), +z, -z
    const [soffit, top, fascia] = roofMats
    const m = new THREE.Mesh(geo, [fascia, fascia, top, soffit, fascia, fascia])
    m.castShadow = m.receiveShadow = true
    g.add(m)
    return g
  }

  if (roof.type === 'shed') {
    // single plane rising across the full v span
    const highSide = base + (roof.pitch / 12) * halfRun * 2
    g.add(
      slabMesh(
        [
          P(-halfRidge, -halfRun, base),
          P(halfRidge, -halfRun, base),
          P(halfRidge, halfRun, highSide),
          P(-halfRidge, halfRun, highSide),
        ],
        roofMats,
        thick,
      ),
    )
    return g
  }

  if (roof.type === 'hip') {
    // equal pitch all around: ridge shrinks by the run on each end
    const ridgeH = base + rise
    const ridgeHalf = Math.max(0, halfRidge - halfRun)
    const c1 = P(-halfRidge, -halfRun, base)
    const c2 = P(halfRidge, -halfRun, base)
    const c3 = P(halfRidge, halfRun, base)
    const c4 = P(-halfRidge, halfRun, base)
    const r1 = P(-ridgeHalf, 0, ridgeH)
    const r2 = P(ridgeHalf, 0, ridgeH)
    g.add(slabMesh([c1, c2, r2, r1], roofMats, thick))
    g.add(slabMesh([c3, c4, r1, r2], roofMats, thick))
    g.add(slabMesh([c2, c3, r2], roofMats, thick))
    g.add(slabMesh([c4, c1, r1], roofMats, thick))
    return g
  }

  // gable
  const ridgeH = base + rise
  g.add(
    slabMesh(
      [P(-halfRidge, -halfRun, base), P(halfRidge, -halfRun, base), P(halfRidge, 0, ridgeH), P(-halfRidge, 0, ridgeH)],
      roofMats,
      thick,
    ),
  )
  g.add(
    slabMesh(
      [P(halfRidge, halfRun, base), P(-halfRidge, halfRun, base), P(-halfRidge, 0, ridgeH), P(halfRidge, 0, ridgeH)],
      roofMats,
      thick,
    ),
  )

  // gable end triangles (wall material), inset to the wall line (no overhang)
  const wallHalfRidge = halfRidge - over
  const wallHalfRun = halfRun - over
  const endRidgeH = base + (roof.pitch / 12) * wallHalfRun
  for (const s of [-1, 1]) {
    const tri = new THREE.BufferGeometry()
    tri.setFromPoints([
      P(s * wallHalfRidge, -wallHalfRun, base),
      P(s * wallHalfRidge, wallHalfRun, base),
      P(s * wallHalfRidge, 0, endRidgeH),
    ])
    tri.computeVertexNormals()
    const m = new THREE.Mesh(tri, std(body.wallColor, { side: THREE.DoubleSide }))
    m.castShadow = true
    g.add(m)
  }
  return g
}

/**
 * Thin slab under a quad or triangle face (roof plane with visual thickness).
 * Materials are [soffit, top, fascia], matched to three geometry groups.
 */
function slabMesh(corners: THREE.Vector3[], mats: THREE.Material[], thickness: number): THREE.Mesh {
  const n = corners.length
  const [a, b, , d] = [corners[0], corners[1], corners[2], corners[n - 1]]
  const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize()
  if (normal.y < 0) normal.negate()
  const offset = normal.clone().multiplyScalar(thickness)
  const top = corners.map((p) => p.clone().add(offset))
  const verts: THREE.Vector3[] = []
  const face = (pts: THREE.Vector3[], flip: boolean) => {
    for (let i = 1; i < pts.length - 1; i++) {
      if (flip) verts.push(pts[0], pts[i + 1], pts[i])
      else verts.push(pts[0], pts[i], pts[i + 1])
    }
  }
  face(corners, true) // bottom (soffit)
  const soffitCount = verts.length
  face(top, false) // top
  const topCount = verts.length - soffitCount
  for (let i = 0; i < n; i++) {
    const p = corners[i]
    const q = corners[(i + 1) % n]
    const p2 = top[i]
    const q2 = top[(i + 1) % n]
    verts.push(p, q, q2, p, q2, p2)
  }
  const geo = new THREE.BufferGeometry().setFromPoints(verts)
  geo.computeVertexNormals()
  planarUv(geo, corners[0], corners[1], normal)
  geo.addGroup(0, soffitCount, 0)
  geo.addGroup(soffitCount, topCount, 1)
  geo.addGroup(soffitCount + topCount, n * 6, 2)
  const m = new THREE.Mesh(geo, mats)
  m.castShadow = m.receiveShadow = true
  return m
}

/** UVs in feet, projected onto the slab's own plane (planks run across it) */
function planarUv(geo: THREE.BufferGeometry, origin: THREE.Vector3, along: THREE.Vector3, normal: THREE.Vector3) {
  const e1 = new THREE.Vector3().subVectors(along, origin).normalize()
  const e2 = new THREE.Vector3().crossVectors(normal, e1).normalize()
  const pos = geo.attributes.position
  const uv = new Float32Array(pos.count * 2)
  const p = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).sub(origin)
    uv[i * 2] = p.dot(e1)
    uv[i * 2 + 1] = p.dot(e2)
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
}

/** rescale 0..1 box UVs to world feet */
function scaleUv(geo: THREE.BufferGeometry, su: number, sv: number) {
  const uv = geo.attributes.uv
  if (!uv) return
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv)
  uv.needsUpdate = true
}

function boxFromCorners(origin: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, lu: number, lv: number, h: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(lu, h, lv)
  const m = new THREE.Matrix4().makeBasis(u.clone(), new THREE.Vector3(0, 1, 0), v.clone())
  geo.applyMatrix4(m)
  const center = origin.clone().addScaledVector(u, lu / 2).addScaledVector(v, lv / 2).add(new THREE.Vector3(0, h / 2, 0))
  geo.translate(center.x, center.y, center.z)
  return geo
}

// ---------------------------------------------------------------- deck

const PLANK_W = 0.458 // 5.5" board
const PLANK_GAP = 0.04
const PLANK_T = 0.12

function buildDeck(body: Extract<Body, { kind: 'deck' }>, region: SketchEntity): THREE.Object3D {
  const g = new THREE.Group()
  const pts = tessellate(region)
  const top = Math.max(0.2, body.heightFt)

  // structural sub-slab: fills the gaps between planks with shadow
  const slab = extrudeRegion(region, 0.35, std(palette.deckPost, { roughness: 1 }))
  slab.position.y = top - PLANK_T - 0.36
  g.add(slab)

  const planks = buildPlanks(pts, body.plankDirDeg, top)
  if (planks) g.add(planks)

  if (body.skirt) g.add(buildSkirt(pts, top - PLANK_T))
  if (body.posts && top > 0.9) g.add(buildPosts(pts, top))
  if (body.railEdges && body.railEdges.length > 0) g.add(buildRails(pts, body.railEdges, top))
  return g
}

/** plank strips clipped to the region, hue-jittered, merged into one mesh */
function buildPlanks(pts: Pt2[], dirDeg: number, topY: number): THREE.Mesh | null {
  const ang = (dirDeg * Math.PI) / 180
  const u = { x: Math.cos(ang), y: Math.sin(ang) }
  const v = { x: -u.y, y: u.x }
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity
  for (const p of pts) {
    const pu = p.x * u.x + p.y * u.y
    const pv = p.x * v.x + p.y * v.y
    minU = Math.min(minU, pu); maxU = Math.max(maxU, pu)
    minV = Math.min(minV, pv); maxV = Math.max(maxV, pv)
  }
  const regionRing: [number, number][] = pts.map((p) => [p.x, p.y])
  regionRing.push(regionRing[0])

  const geos: THREE.BufferGeometry[] = []
  const base = new THREE.Color(palette.weatheredDeck)
  let idx = 0
  for (let v0 = minV; v0 < maxV; v0 += PLANK_W + PLANK_GAP) {
    const v1 = Math.min(v0 + PLANK_W, maxV)
    const corners: [number, number][] = [
      [minU - 1, v0],
      [maxU + 1, v0],
      [maxU + 1, v1],
      [minU - 1, v1],
    ].map(([pu, pv]) => [pu * u.x + pv * v.x, pu * u.y + pv * v.y]) as [number, number][]
    corners.push(corners[0])
    const clipped = polygonClipping.intersection([[regionRing]], [[corners]])
    // deterministic per-plank shade jitter
    const jitter = ((idx * 2654435761) % 100) / 100
    idx++
    const col = base.clone().offsetHSL(0.01 * (jitter - 0.5), 0.04 * (jitter - 0.5), 0.06 * (jitter - 0.5))
    for (const poly of clipped) {
      for (const ring of poly) {
        if (ring.length < 4) continue
        const shape = new THREE.Shape()
        ring.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)))
        const geo = new THREE.ExtrudeGeometry(shape, { depth: PLANK_T, bevelEnabled: false })
        geo.rotateX(-Math.PI / 2)
        geo.translate(0, topY, 0)
        colorize(geo, col)
        geos.push(geo)
        break // outer ring only; plank holes are not a thing
      }
    }
  }
  if (!geos.length) return null
  const merged = mergeGeometries(geos)
  geos.forEach((g) => g.dispose())
  const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }))
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

function colorize(geo: THREE.BufferGeometry, col: THREE.Color) {
  const count = geo.attributes.position.count
  const colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    colors[i * 3] = col.r
    colors[i * 3 + 1] = col.g
    colors[i * 3 + 2] = col.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
}

/** perimeter band from just under the planks down to grade */
function buildSkirt(pts: Pt2[], topY: number): THREE.Group {
  const g = new THREE.Group()
  const mat = std(palette.deckPost, { roughness: 1 })
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (len < 0.1) continue
    const angDoc = Math.atan2(b.y - a.y, b.x - a.x)
    const box = new THREE.Mesh(new THREE.BoxGeometry(len, topY, 0.12), mat)
    box.position.set((a.x + b.x) / 2, topY / 2, -(a.y + b.y) / 2)
    box.rotation.y = angDoc
    box.castShadow = true
    g.add(box)
  }
  return g
}

function buildPosts(pts: Pt2[], top: number): THREE.Group {
  const g = new THREE.Group()
  const postMat = std(palette.deckPost)
  const postGeo = new THREE.BoxGeometry(0.5, 1, 0.5)
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length
  for (const p of cornerSamples(pts)) {
    const inX = p.x + (cx - p.x) * 0.04
    const inY = p.y + (cy - p.y) * 0.04
    const h = top - PLANK_T
    if (h <= 0) continue
    const post = new THREE.Mesh(postGeo, postMat)
    post.scale.y = h
    post.position.set(inX, h / 2, -inY)
    post.castShadow = true
    g.add(post)
  }
  return g
}

const RAIL_H = 3
const RAIL_POST_SPACING = 5

function buildRails(pts: Pt2[], edges: number[], top: number): THREE.Group {
  const g = new THREE.Group()
  const mat = std(palette.deckPost)
  const postGeo = new THREE.BoxGeometry(0.3, RAIL_H, 0.3)
  // stored edge list may over-cover (e.g. "all edges"); dedupe modulo perimeter
  const uniq = [...new Set(edges.map((ei) => ((ei % pts.length) + pts.length) % pts.length))]
  for (const ei of uniq) {
    const a = pts[ei]
    const b = pts[(ei + 1) % pts.length]
    if (!a || !b) continue
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (len < 0.5) continue
    const angDoc = Math.atan2(b.y - a.y, b.x - a.x)
    const n = Math.max(1, Math.ceil(len / RAIL_POST_SPACING))
    for (let k = 0; k <= n; k++) {
      const t = k / n
      const post = new THREE.Mesh(postGeo, mat)
      post.position.set(a.x + (b.x - a.x) * t, top + RAIL_H / 2, -(a.y + (b.y - a.y) * t))
      post.castShadow = true
      g.add(post)
    }
    // cap + mid rail
    for (const [h, ry, rz] of [
      [top + RAIL_H, 0.15, 0.4],
      [top + RAIL_H / 2, 0.12, 0.12],
    ]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len, ry, rz), mat)
      rail.position.set((a.x + b.x) / 2, h, -(a.y + b.y) / 2)
      rail.rotation.y = angDoc
      rail.castShadow = true
      g.add(rail)
    }
  }
  return g
}

/** corner verts plus midpoints of long edges, for post placement */
function cornerSamples(pts: { x: number; y: number }[]): { x: number; y: number }[] {
  const out = [...pts]
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    const n = Math.floor(len / 8)
    for (let k = 1; k <= n; k++) {
      out.push({ x: a.x + ((b.x - a.x) * k) / (n + 1), y: a.y + ((b.y - a.y) * k) / (n + 1) })
    }
  }
  return out
}

// ---------------------------------------------------------------- terrain

const TERRAIN_COLORS = {
  grass: palette.grass,
  dirt: palette.dirt,
  gravel: palette.gravel,
  stone: palette.stone,
} as const

function buildTerrain(body: Extract<Body, { kind: 'terrain' }>, region: SketchEntity): THREE.Object3D {
  const base = body.baseElevationFt ?? 0
  if (body.surface === 'water') {
    const shape = toShape(region)
    const geo = new THREE.ShapeGeometry(shape)
    geo.rotateX(-Math.PI / 2)
    const mesh = new THREE.Mesh(geo, makeWaterMaterial())
    // comfortably above the underlay so depth resolves cleanly at any angle
    mesh.position.y = base + 0.12
    mesh.receiveShadow = true
    return mesh
  }
  // ExtrudeGeometry's world UV generator already gives the top face UVs in feet
  const mat =
    body.surface === 'stone'
      ? std(palette.stone, { roughness: 0.75, map: paverMap(8), envMapIntensity: 0.5 })
      : std(TERRAIN_COLORS[body.surface], { roughness: 1 })
  const mesh = extrudeRegion(region, 0.08, mat)
  mesh.position.y = base
  mesh.castShadow = false
  return mesh
}

// ---------------------------------------------------------------- path

const PATH_COLORS = { gravel: palette.gravel, stone: '#9b9585', dirt: palette.dirt } as const

/** open polyline + width -> flat ribbon with mitred joints */
function buildPath(body: Extract<Body, { kind: 'path' }>, entity: SketchEntity): THREE.Object3D | null {
  const pts = tessellate(entity)
  if (pts.length < 2) return null
  const half = body.widthFt / 2

  // per-vertex averaged normals, miter length clamped
  const normals: Pt2[] = pts.map((_, i) => {
    const prev = pts[Math.max(0, i - 1)]
    const next = pts[Math.min(pts.length - 1, i + 1)]
    const dx = next.x - prev.x
    const dy = next.y - prev.y
    const len = Math.hypot(dx, dy) || 1
    return { x: -dy / len, y: dx / len }
  })

  const verts: THREE.Vector3[] = []
  const L = (i: number) => new THREE.Vector3(pts[i].x + normals[i].x * half, 0.07, -(pts[i].y + normals[i].y * half))
  const R = (i: number) => new THREE.Vector3(pts[i].x - normals[i].x * half, 0.07, -(pts[i].y - normals[i].y * half))
  for (let i = 0; i < pts.length - 1; i++) {
    const l0 = L(i), r0 = R(i), l1 = L(i + 1), r1 = R(i + 1)
    verts.push(l0, r0, r1, l0, r1, l1)
  }
  const geo = new THREE.BufferGeometry().setFromPoints(verts)
  geo.computeVertexNormals()
  const mesh = new THREE.Mesh(geo, std(PATH_COLORS[body.surface], { roughness: 1 }))
  mesh.receiveShadow = true
  return mesh
}
