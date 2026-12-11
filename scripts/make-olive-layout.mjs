/**
 * Builds "Olive Residence — Pool House" as an importable .sauna file.
 *
 * Dimensions come from the Olive Residence floor plan (sheet 7.27.2026):
 *   SAUNA 8'-0" x 6'-0"  |  POOL STORAGE 8'-4" x 5'-3"
 *   POOL BATH 7'-0" x 6'-1"  |  OUTDOOR SHOWER (rain head)
 *   COVERED BBQ 23'-4" x 22'-8", all 10'-0" ceilings.
 * Materials/planting follow the Banyan Bay visioning renderings: white stucco,
 * dark window frames, flat roofs with warm wood soffits, palms, long pool.
 *
 * Run: node scripts/make-olive-layout.mjs
 */
import { writeFileSync } from 'node:fs'
import { zipSync, strToU8 } from 'fflate'

// ---------------------------------------------------------------- palette
const C = {
  stucco: '#ece8df',
  stuccoWarm: '#ded7c9',
  roofDark: '#3a3a38',
  soffit: '#a97a4c',
  frame: '#31312e',
  glass: '#a6c6cf',
  cedar: '#b07d54',
}

// ---------------------------------------------------------------- helpers
const sketch = []
const bodies = []
const props = []
let n = 0
const uid = (p) => `${p}${(++n).toString(36)}`

/** closed region from (x,y) corner pairs, doc feet, x east / y north */
function region(id, pts) {
  sketch.push({ id, rev: 0, verts: pts.map(([x, y]) => ({ x, y, bulge: 0 })), closed: true })
  return id
}
const rect = (id, x0, y0, x1, y1) =>
  region(id, [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ])

function house(regionId, opts) {
  bodies.push({
    kind: 'house',
    id: uid('b'),
    rev: 0,
    regionId,
    wallHeightFt: opts.wallHeightFt ?? 10,
    wallColor: opts.wallColor ?? C.stucco,
    glassEdges: opts.glassEdges ?? [],
    openEdges: opts.openEdges ?? [],
    glassColor: C.glass,
    frameColor: C.frame,
    roof: {
      type: opts.roofType ?? 'flat',
      pitch: 0,
      overhangFt: opts.overhangFt ?? 0,
      ridgeAxis: 'long',
      color: opts.roofColor ?? C.roofDark,
      soffitColor: opts.soffitColor ?? C.soffit,
      fasciaColor: opts.fasciaColor ?? C.roofDark,
    },
  })
}

const terrain = (regionId, surface) => bodies.push({ kind: 'terrain', id: uid('b'), rev: 0, regionId, surface })

const prop = (catalogId, x, y, opts = {}) =>
  props.push({
    id: uid('p'),
    rev: 0,
    catalogId,
    transform: { x, y, rotation: opts.rot ?? 0, scale: opts.scale ?? 1 },
    seed: opts.seed ?? Math.floor(Math.abs(x * 31 + y * 17)) % 97,
  })

// ---------------------------------------------------------------- pool house
// Wall thickness is 0.55 ft, applied inside the region outline, so interior
// clears match the plan: 8'-4" + 7'-0" wide, 6'-0" + 5'-3" deep, plus a 6"
// partition between the two room rows.
const W = 16.93 // 0.55 + 8.33 (sauna/storage) + 0.5 partition + 7.0 (bath) + 0.55
const D = 12.85 // 0.55 + 6.0 (sauna) + 0.5 partition + 5.25 (storage) + 0.55
const XMID = 9.13 // partition centerline between the west and east rooms
const YMID = 6.05 // partition centerline between the north and south rooms

// Edge order below: 0 storage back wall, 1 outdoor-shower opening, 2 east,
// 3 north, 4 sauna west wall (glazed onto the BBQ lanai), 5 storage west wall.
const pavilion = region('r-pavilion', [
  [0, 0],
  [XMID, 0],
  [W, 0],
  [W, D],
  [0, D],
  [0, YMID],
])
house(pavilion, {
  wallHeightFt: 11, // raised volume — reads as massing and clears the lanai roof
  overhangFt: 2.5,
  glassEdges: [4],
  openEdges: [1],
})

// interior partitions: walls only, no roof of their own
const partitions = [
  ['r-part-ew', 0.55, YMID - 0.25, W - 0.55, YMID + 0.25], // sauna/bath | storage/shower
  ['r-part-n', XMID - 0.25, YMID + 0.25, XMID + 0.25, D - 0.55], // sauna | pool bath
  ['r-part-s', XMID - 0.25, 0.55, XMID + 0.25, YMID - 0.25], // storage | outdoor shower
]
for (const [id, x0, y0, x1, y1] of partitions) {
  house(rect(id, x0, y0, x1, y1), { wallHeightFt: 10, roofType: 'none', wallColor: C.stuccoWarm })
}

// sauna interior: cedar bench along the north wall (8'-0" x 6'-0" room)
const bench = rect('r-bench', 0.55, D - 2.6, XMID - 0.25, D - 0.55)
house(bench, { wallHeightFt: 1.6, roofType: 'none', wallColor: C.cedar })

// ---------------------------------------------------------------- covered BBQ
// 23'-4" x 22'-8", open on the south and west, solid against the pool house.
const BBQ_W = 23.33
const BBQ_D = 22.67
const bbq = region('r-bbq', [
  [-BBQ_W, 0],
  [0, 0],
  [0, BBQ_D],
  [-BBQ_W, BBQ_D],
])
house(bbq, { wallHeightFt: 10, overhangFt: 2, openEdges: [0, 3] })

// gas fireplace mass on the lanai's east wall (plan: GAS FIREPLACE)
house(rect('r-fireplace', -2.2, 8.0, -0.55, 13.5), {
  wallHeightFt: 10,
  roofType: 'none',
  wallColor: C.stuccoWarm,
})

// ---------------------------------------------------------------- pool terrace
terrain(rect('r-terrace', -30, -42, 24, -0.6), 'stone')
terrain(rect('r-pool', -4, -36, 8, -8), 'water')
// planted strip between the terrace and the buildings
terrain(rect('r-bed', -30, -0.6, 24, 0), 'dirt')

// ---------------------------------------------------------------- planting
const HALF_PI = Math.PI / 2
// palms framing the terrace, loosely following the rendering's grove
for (const [x, y, s] of [
  [-34, -6, 1.15],
  [-31, -20, 0.95],
  [-27, -34, 1.1],
  [-14, -44, 0.9],
  [2, -46, 1.05],
  [16, -40, 0.95],
  [26, -26, 1.15],
  [28, -8, 1.0],
  [22, 6, 1.1],
  [-30, 10, 1.05],
  [-16, 26, 0.95],
  [10, 20, 1.1],
]) {
  prop('palm', x, y, { scale: s })
}

// loungers flanking the long pool, facing the water
for (let i = 0; i < 4; i++) {
  prop('lounger', 11.5, -12 - i * 6.5, { rot: -HALF_PI })
}
for (let i = 0; i < 3; i++) {
  prop('lounger', -7.5, -14 - i * 6.5, { rot: HALF_PI })
}

// fire pit lounge at the far end of the terrace
prop('firePit', -16, -30)
prop('bench', -16, -35, { scale: 1.1 })
prop('bench', -16, -25, { rot: Math.PI, scale: 1.1 })

// shrubs: planter beds along the buildings and pool edge
for (const [x, y] of [
  [-26, 1.2],
  [-21, 1.2],
  [-16, 1.2],
  [-9, 1.2],
  [-3, 1.2],
  [3, 1.2],
  [10, 1.2],
  [15, 1.2],
  [20, -3],
  [20, -9],
  [-12, -6],
  [-12, -12],
  [13, -34],
  [-9, -34],
]) {
  prop('shrub', x, y, { scale: 0.8 + ((Math.abs(x + y) % 5) / 10) })
}

for (const [x, y] of [
  [-20, -38],
  [17, -18],
  [-24, -12],
]) {
  prop('rock', x, y, { scale: 1.2 })
}

// ---------------------------------------------------------------- doc
const now = Date.now()
const doc = {
  version: 1,
  id: 'olive-pool-house',
  name: 'Olive Residence — Pool House',
  createdAt: now,
  modifiedAt: now,
  underlays: [],
  sketch,
  bodies,
  props,
  meshes: [],
  environment: { preset: 'day', biome: 'tropical', windStrength: 0.55, steamEnabled: true, northDeg: 0 },
  savedViews: [],
}

const zip = zipSync({ 'doc.json': [strToU8(JSON.stringify(doc)), { level: 6 }] })
const out = new URL('../Olive-Residence-Pool-House.sauna', import.meta.url)
writeFileSync(out, zip)
console.log(
  `wrote ${out.pathname}\n  ${sketch.length} regions, ${bodies.length} bodies, ${props.length} props`,
)
