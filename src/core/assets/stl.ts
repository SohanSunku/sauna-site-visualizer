import * as THREE from 'three'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import { mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'

export interface StlImportInfo {
  geometry: THREE.BufferGeometry
  /** raw bbox size in source units */
  size: THREE.Vector3
  triangles: number
  /** best-guess source unit */
  guessedUnit: SourceUnit
}

export type SourceUnit = 'mm' | 'cm' | 'in' | 'ft' | 'm'

export const UNIT_TO_FEET: Record<SourceUnit, number> = {
  mm: 1 / 304.8,
  cm: 1 / 30.48,
  in: 1 / 12,
  ft: 1,
  m: 3.280839895,
}

export const TRIANGLE_WARN_THRESHOLD = 1_500_000

/**
 * Parse an STL and clean it up for stylized rendering:
 * STL is non-indexed soup — mergeVertices + creased normals stop over-tessellated
 * CAD exports from sparkling under flat-ish lighting.
 */
export async function parseStl(buffer: ArrayBuffer): Promise<StlImportInfo> {
  const loader = new STLLoader()
  let geometry = loader.parse(buffer)
  geometry.deleteAttribute('normal')
  geometry = mergeVertices(geometry, 1e-4)
  geometry = toCreasedNormals(geometry, THREE.MathUtils.degToRad(35))

  geometry.computeBoundingBox()
  const size = new THREE.Vector3()
  geometry.boundingBox!.getSize(size)
  const triangles = (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3

  return { geometry, size, triangles, guessedUnit: guessUnit(Math.max(size.x, size.y, size.z)) }
}

/**
 * A sauna's largest dimension is roughly 6–12 ft (≈ 2–4 m ≈ 72–150 in ≈ 1800–3700 mm).
 * STL carries no units, so guess from magnitude; the import dialog always confirms.
 */
export function guessUnit(maxDim: number): SourceUnit {
  if (maxDim >= 1000) return 'mm'
  if (maxDim >= 100) return 'cm'
  if (maxDim >= 30) return 'in'
  if (maxDim >= 4.5) return 'ft'
  return 'm'
}

/**
 * Most CAD exports (Fusion 360 included) are Z-up; three.js is Y-up.
 * Rotate once at import when the user confirms Z-up in the dialog.
 */
export function zUpToYUp(geometry: THREE.BufferGeometry): void {
  geometry.rotateX(-Math.PI / 2)
}

/**
 * Recenter geometry: XZ centered on origin, min-Y dropped to 0 so placing at
 * ground level "just works". Mutates the geometry; call once at import.
 */
export function groundAndCenter(geometry: THREE.BufferGeometry): void {
  geometry.computeBoundingBox()
  const bb = geometry.boundingBox!
  const cx = (bb.min.x + bb.max.x) / 2
  const cz = (bb.min.z + bb.max.z) / 2
  geometry.translate(-cx, -bb.min.y, -cz)
}
