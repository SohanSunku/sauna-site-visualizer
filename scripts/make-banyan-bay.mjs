/**
 * Builds "Banyan Bay Residence" as an importable .sauna file — the whole house,
 * massing approximated from the OLA visioning renderings (01-06).
 *
 * Composition follows rendering 03/06 specifically:
 *   - the pool cabana is an ATTACHED east wing under one big pitched thatch
 *     roof, not a detached pavilion
 *   - deep roof overhangs throughout (5-7 ft), warm wood soffits underneath
 *   - the house and rear terrace sit on a 3 ft podium; the lawn is below it,
 *     with wide steps down beside the pool
 *   - the pool is a raised basin projecting south OUT of the terrace into the
 *     lawn, water just under its coping
 *
 * Scale is anchored to the Olive Residence pool-house wing, which IS dimensioned
 * (sauna 8'-0" x 6'-0", covered BBQ 23'-4" x 22'-8", 10'-0" clg) and sits inside
 * the cabana wing at its real size. The main house is read off the renderings
 * and is approximate — expect +/-20%.
 *
 * Site convention: pool and lawn to the south (-y), motor court to the north.
 *
 * Run: node scripts/make-banyan-bay.mjs
 */
import { writeFileSync } from 'node:fs'
import { zipSync, strToU8 } from 'fflate'

const C = {
  stucco: '#ece8df',
  stuccoWarm: '#ded7c9',
  roofDark: '#3a3a38',
  thatch: '#c0a06a',
  soffit: '#a97a4c',
  frame: '#31312e',
  glass: '#a6c6cf',
  garageGlass: '#41474a',
  stone: '#bdb7ab',
  coping: '#cfc9bd',
}

// The house floor and rear terrace sit one podium above the lawn.
const PODIUM_H = 3
const GROUND_BASE = PODIUM_H
const GROUND_H = 12
const UPPER_BASE = GROUND_BASE + GROUND_H
const UPPER_H = 11

const sketch = []
const bodies = []
const props = []
let n = 0
const uid = (p) => `${p}${(++n).toString(36)}`

function region(id, pts) {
  sketch.push({ id, rev: 0, verts: pts.map(([x, y]) => ({ x, y, bulge: 0 })), closed: true })
  return id
}
/** CCW rectangle. Edge order: 0 south, 1 east, 2 north, 3 west. */
const rect = (id, x0, y0, x1, y1) =>
  region(id, [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ])

function house(regionId, opts = {}) {
  bodies.push({
    kind: 'house',
    id: uid('b'),
    rev: 0,
    regionId,
    wallHeightFt: opts.h ?? GROUND_H,
    wallColor: opts.wallColor ?? C.stucco,
    baseElevationFt: opts.base ?? 0,
    cladding: opts.cladding ?? 'stucco',
    windows: opts.windows,
    glassEdges: opts.glassEdges ?? [],
    openEdges: opts.openEdges ?? [],
    glassColor: opts.glassColor ?? C.glass,
    frameColor: C.frame,
    roof: {
      type: opts.roofType ?? 'flat',
      pitch: opts.pitch ?? 0,
      overhangFt: opts.overhang ?? 0,
      ridgeAxis: opts.ridgeAxis ?? 'long',
      color: opts.roofColor ?? C.roofDark,
      soffitColor: C.soffit,
      fasciaColor: opts.fasciaColor ?? opts.roofColor ?? C.roofDark,
    },
  })
}

const terrain = (regionId, surface, baseElevationFt = 0) =>
  bodies.push({ kind: 'terrain', id: uid('b'), rev: 0, regionId, surface, baseElevationFt })

const prop = (catalogId, x, y, opts = {}) =>
  props.push({
    id: uid('p'),
    rev: 0,
    catalogId,
    transform: { x, y, rotation: opts.rot ?? 0, scale: opts.scale ?? 1 },
    seed: opts.seed ?? Math.floor(Math.abs(x * 31 + y * 17)) % 97,
  })

const WIN_MAIN = { sillFt: 2.5, headFt: 9.5, widthFt: 6, spacingFt: 4 }
const WIN_UPPER = { sillFt: 2.5, headFt: 8.5, widthFt: 6, spacingFt: 3.5 }
const WIN_GARAGE = { edges: [2], sillFt: 0.5, headFt: 8.5, widthFt: 9, spacingFt: 3 }

// ---------------------------------------------------------------- podium
// The plinth the house and terrace stand on. Everything above is at +3.
house(rect('r-podium', -62, -40, 70, 42), {
  h: PODIUM_H,
  roofType: 'none',
  wallColor: C.stone,
})
terrain(rect('r-terrace', -62, -40, 70, 42), 'stone', PODIUM_H)

// wide steps down to the lawn, east of the pool (rendering 03)
const STEP_RISE = PODIUM_H / 4
for (let i = 0; i < 3; i++) {
  const y1 = -40 - i * 1.5
  house(rect(`r-step${i}`, 12, y1 - 1.5, 44, y1), {
    h: PODIUM_H - (i + 1) * STEP_RISE,
    roofType: 'none',
    wallColor: C.stone,
  })
}
// entry steps on the motor-court side
for (let i = 0; i < 3; i++) {
  const y0 = 42 + i * 1.4
  house(rect(`r-estep${i}`, -11, y0, 11, y0 + 1.4), {
    h: PODIUM_H - (i + 1) * STEP_RISE,
    roofType: 'none',
    wallColor: C.stone,
  })
}

// ---------------------------------------------------------------- main house
// Two-storey centre block with the upper floor cantilevered south over a
// ground-level loggia; single-storey wings either side. Deep overhangs.

house(rect('r-centre-gf', -26, 0, 26, 34), {
  base: GROUND_BASE,
  h: GROUND_H,
  roofType: 'none', // the upper floor's slab is this floor's ceiling
  glassEdges: [0], // full-height glazing onto the terrace
  windows: { ...WIN_MAIN, edges: [1, 2, 3] },
})

house(rect('r-centre-upper', -26, -9, 26, 34), {
  base: UPPER_BASE,
  h: UPPER_H,
  overhang: 6,
  windows: WIN_UPPER,
})

// loggia under the cantilever: columns and a header, no walls
house(rect('r-loggia', -26, -9, 26, 0), {
  base: GROUND_BASE,
  h: GROUND_H,
  roofType: 'none',
  openEdges: [0, 1, 2, 3],
})

house(rect('r-west-wing', -58, 2, -26, 32), {
  base: GROUND_BASE,
  h: 12.5,
  overhang: 5.5,
  windows: WIN_MAIN,
})

house(rect('r-garage', 26, 8, 58, 32), {
  base: GROUND_BASE,
  h: GROUND_H,
  overhang: 4,
  windows: WIN_GARAGE,
  glassColor: C.garageGlass,
})

// entry: a wood-clad box projecting into the motor court, glazed on its face
house(rect('r-entry', -7, 34, 7, 41), {
  base: GROUND_BASE,
  h: 14,
  overhang: 3,
  cladding: 'batten',
  glassEdges: [2],
})

// ---------------------------------------------------------------- cabana wing
// Attached east wing, under one big pitched thatch roof with 7 ft eaves — the
// structure at the right of renderings 03 and 06. Holds the Olive pool-house
// rooms at their real plan dimensions.

const BBQ_W = 23.33 // 23'-4"
const BBQ_D = 22.67 // 22'-8"
const CAB_X0 = 26
const CAB_X1 = CAB_X0 + BBQ_W // 49.33
const CAB_Y0 = -26
const CAB_Y1 = CAB_Y0 + BBQ_D // -3.33

// covered BBQ / outdoor living, open to the pool (west) and south
house(rect('r-bbq', CAB_X0, CAB_Y0, CAB_X1, CAB_Y1), {
  base: GROUND_BASE,
  h: GROUND_H,
  roofType: 'hip',
  pitch: 4,
  overhang: 7,
  roofColor: C.thatch,
  fasciaColor: C.soffit,
  openEdges: [0, 3],
})

// covered walk tying the cabana roof back into the garage wing
house(rect('r-cab-link', CAB_X0, CAB_Y1, CAB_X1, 8), {
  base: GROUND_BASE,
  h: GROUND_H,
  overhang: 3,
  openEdges: [1, 3],
})

// --- the Olive pool-house block, real dimensions, east end of the cabana ---
const PH_X = CAB_X1
const PH_Y = CAB_Y0
const W = 16.93 // 0.55 + 8.33 (sauna/storage) + 0.5 partition + 7.0 (bath) + 0.55
const D = 12.85 // 0.55 + 6.0 (sauna) + 0.5 partition + 5.25 (storage) + 0.55
const XMID = 9.13
const YMID = 6.05

// edges: 0 storage back wall, 1 outdoor-shower opening, 2 east, 3 north,
// 4 sauna west wall (glazed, facing the pool), 5 storage west wall
house(
  region('r-ph', [
    [PH_X, PH_Y],
    [PH_X + XMID, PH_Y],
    [PH_X + W, PH_Y],
    [PH_X + W, PH_Y + D],
    [PH_X, PH_Y + D],
    [PH_X, PH_Y + YMID],
  ]),
  { base: GROUND_BASE, h: 11, overhang: 4, glassEdges: [4], openEdges: [1] },
)

for (const [id, x0, y0, x1, y1] of [
  ['r-ph-part-ew', 0.55, YMID - 0.25, W - 0.55, YMID + 0.25],
  ['r-ph-part-n', XMID - 0.25, YMID + 0.25, XMID + 0.25, D - 0.55],
  ['r-ph-part-s', XMID - 0.25, 0.55, XMID + 0.25, YMID - 0.25],
]) {
  house(rect(id, PH_X + x0, PH_Y + y0, PH_X + x1, PH_Y + y1), {
    base: GROUND_BASE,
    h: 10,
    roofType: 'none',
    wallColor: C.stuccoWarm,
  })
}
// cedar bench in the sauna
house(rect('r-ph-bench', PH_X + 0.55, PH_Y + D - 2.6, PH_X + XMID - 0.25, PH_Y + D - 0.55), {
  base: GROUND_BASE,
  h: 1.6,
  roofType: 'none',
  wallColor: '#b07d54',
})

// ---------------------------------------------------------------- pool
// Raised basin projecting south out of the terrace into the lawn, water sitting
// just under the coping — the infinity edge in renderings 03 and 06.
const POOL = { x0: -16, y0: -64, x1: 4, y1: -30 }
house(rect('r-pool-basin', POOL.x0, POOL.y0, POOL.x1, POOL.y1), {
  h: PODIUM_H,
  roofType: 'none',
  wallColor: C.coping,
})
// water sits a hair PROUD of the coping — the basin is a solid block, so
// anything below its top face is buried inside it. Brim-full reads as the
// infinity edge in the reference anyway.
terrain(rect('r-pool', POOL.x0 + 0.8, POOL.y0 + 0.8, POOL.x1 - 0.8, POOL.y1 - 0.8), 'water', PODIUM_H - 0.05)

// ---------------------------------------------------------------- planting
// raised planters: a low stone box with soil sitting on top of it
const PLANTER_H = 2
function planter(id, x0, y0, x1, y1, base = PODIUM_H) {
  house(rect(`${id}-wall`, x0, y0, x1, y1), {
    base,
    h: PLANTER_H,
    roofType: 'none',
    wallColor: C.stone,
  })
  terrain(rect(id, x0 + 0.6, y0 + 0.6, x1 - 0.6, y1 - 0.6), 'dirt', base + PLANTER_H)
}
planter('r-bed-poolw', -26, -38, -18, -12)
planter('r-bed-poole', 6, -38, 12, -12)
planter('r-bed-steps', 46, -40, 56, -12)
planter('r-bed-house', -24, -11, 24, -6)
// planters flanking the pool where it juts into the lawn (rendering 03)
planter('r-bed-lawnw', -30, -60, -18, -44, 0)
planter('r-bed-lawne', 6, -60, 18, -44, 0)

const HALF_PI = Math.PI / 2

// canopy trees framing the house — banyan stand-ins
for (const [x, y, s] of [
  [-74, -22, 1.8],
  [-68, 32, 1.6],
  [80, 12, 1.7],
  [74, -44, 1.5],
  [-34, 74, 1.6],
  [38, 66, 1.8],
]) {
  prop('oak', x, y, { scale: s })
}

for (const [x, y, s] of [
  [-52, -50, 1.15],
  [-42, -70, 0.95],
  [-24, -80, 1.1],
  [8, -82, 1.0],
  [30, -74, 1.05],
  [54, -70, 1.15],
  [76, -30, 0.95],
  [80, 44, 1.1],
  [44, 88, 1.0],
  [-20, 92, 1.05],
  [-56, 80, 0.95],
  [-70, 48, 1.15],
  [-76, 6, 1.0],
  [66, -8, 1.05],
]) {
  prop('palm', x, y, { scale: s })
}

// loungers on the terrace beside the pool, facing the water
for (let i = 0; i < 4; i++) prop('lounger', 8.5, -34 + i * 6, { rot: -HALF_PI })
for (let i = 0; i < 3; i++) prop('lounger', -20, -32 + i * 6, { rot: HALF_PI })

// fire pit lounge west of the pool
prop('firePit', -34, -30)
prop('bench', -34, -36, { scale: 1.1 })
prop('bench', -34, -24, { rot: Math.PI, scale: 1.1 })

// shrub massing in the planters and along the facades
for (const [x, y] of [
  [-22, -34],
  [-22, -26],
  [-22, -18],
  [9, -34],
  [9, -26],
  [9, -18],
  [-20, -8],
  [-10, -8],
  [2, -8],
  [14, -8],
  [51, -34],
  [51, -24],
  [51, -16],
  [-24, -54],
  [-24, -48],
  [12, -54],
  [12, -48],
  [-60, 6],
  [-60, 30],
  [-30, 45],
  [30, 45],
  [62, 30],
]) {
  prop('shrub', x, y, { scale: 0.85 + ((Math.abs(x + y) % 6) / 12) })
}

for (const [x, y] of [
  [-40, -58],
  [34, -64],
  [-50, 24],
]) {
  prop('rock', x, y, { scale: 1.3 })
}

// ---------------------------------------------------------------- motor court
terrain(rect('r-court', -50, 46, 66, 100), 'gravel')
terrain(rect('r-drive', -12, 46, 12, 100), 'stone')

// ---------------------------------------------------------------- doc
const now = Date.now()
const doc = {
  version: 1,
  id: 'banyan-bay-residence',
  name: 'Banyan Bay Residence',
  createdAt: now,
  modifiedAt: now,
  underlays: [],
  sketch,
  bodies,
  props,
  meshes: [],
  environment: { preset: 'day', biome: 'tropical', windStrength: 0.5, steamEnabled: true, northDeg: 0 },
  savedViews: [],
}

const zip = zipSync({ 'doc.json': [strToU8(JSON.stringify(doc)), { level: 6 }] })
const out = new URL('../Banyan-Bay-Residence.sauna', import.meta.url)
writeFileSync(out, zip)
console.log(`wrote ${out.pathname}\n  ${sketch.length} regions, ${bodies.length} bodies, ${props.length} props`)
