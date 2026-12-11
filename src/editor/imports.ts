import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Pt2 } from '../core/doc/schema'
import { importImage } from '../core/assets/image'
import { rectifyImage } from '../core/assets/rectify'
import { putAsset } from '../core/assets/db'
import { importSauna } from '../core/assets/pack'
import { guessUnit, parseStl, UNIT_TO_FEET, type SourceUnit } from '../core/assets/stl'
import { docActions, useDoc } from './store'
import { eph } from './ephemeral'
import { getEditor } from './editor'

/**
 * Open a .sauna project file: stash its assets, swap the document, and save it
 * as a project of its own (the file's doc id, so it never overwrites another).
 */
export async function openSaunaFile(file: Blob) {
  const doc = await importSauna(file)
  useDoc.getState().hydrate(doc)
  useDoc.temporal.getState().clear()
  const { saveCurrentProject } = await import('./projects')
  await saveCurrentProject(doc)
  setTimeout(() => getEditor().fitView(), 500)
}

/** Route dropped/picked files into the right import dialog flow. */
export async function handleFiles(files: FileList | File[]) {
  for (const file of files) {
    const name = file.name.toLowerCase()
    if (name.endsWith('.sauna')) {
      await openSaunaFile(file)
    } else if (name.endsWith('.stl')) {
      await startStlImport(file)
    } else if (name.endsWith('.glb') || name.endsWith('.gltf')) {
      await startGlbImport(file)
    } else if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/.test(name)) {
      await startUnderlayImport(file)
    }
  }
}

// ---------------------------------------------------------------- underlay

async function startUnderlayImport(file: File) {
  const { blob } = await importImage(file)
  eph().set({
    dialog: { kind: 'rectify', file: blob, objectUrl: URL.createObjectURL(blob) },
  })
}

/** modal confirm with 4 picked corners (image px, TL TR BR BL) */
export async function finishRectify(file: Blob, cornersPx: [Pt2, Pt2, Pt2, Pt2]) {
  const assetHash = await putAsset(file)
  const { blob: rectified, width, height } = await rectifyImage(file, cornersPx)
  const rectifiedHash = await putAsset(rectified)
  addUnderlayToDoc(assetHash, rectifiedHash, height / width, cornersPx)
}

/** modal "already flat" path — no warp */
export async function finishRectifySkip(file: Blob) {
  const assetHash = await putAsset(file)
  const bmp = await createImageBitmap(file)
  const aspect = bmp.height / bmp.width
  bmp.close()
  addUnderlayToDoc(assetHash, undefined, aspect, undefined)
}

function addUnderlayToDoc(
  assetHash: string,
  rectifiedHash: string | undefined,
  aspect: number,
  srcCorners: [Pt2, Pt2, Pt2, Pt2] | undefined,
) {
  const id = docActions().addUnderlay({
    assetHash,
    rectifiedHash,
    srcCorners,
    aspect,
    widthFt: 100, // placeholder until calibration
    transform: { x: 0, y: 0, rotation: 0 },
    opacity: 0.75,
    grayscale: false,
    visible: true,
  })
  eph().set({ dialog: null, selection: { kind: 'underlay', id } })
  // the underlay mesh appears once its texture decodes — fit shortly after
  setTimeout(() => getEditor().fitView(), 500)
}

// ---------------------------------------------------------------- stl

async function startStlImport(file: File) {
  const buffer = await file.arrayBuffer()
  const info = await parseStl(buffer)
  eph().set({
    dialog: {
      kind: 'stl-units',
      format: 'stl',
      name: file.name,
      buffer,
      sizeRaw: { x: info.size.x, y: info.size.y, z: info.size.z },
      triangles: info.triangles,
      guessedUnit: info.guessedUnit,
      zUpDefault: true,
    },
  })
}

/** GLB carries materials; per glTF spec it is meters and Y-up */
async function startGlbImport(file: File) {
  const buffer = await file.arrayBuffer()
  const gltf = await new GLTFLoader().parseAsync(buffer, '')
  const box = new THREE.Box3().setFromObject(gltf.scene)
  const size = box.getSize(new THREE.Vector3())
  let triangles = 0
  gltf.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      const g = o.geometry as THREE.BufferGeometry
      triangles += (g.index ? g.index.count : g.attributes.position.count) / 3
    }
  })
  eph().set({
    dialog: {
      kind: 'stl-units',
      format: 'glb',
      name: file.name,
      buffer,
      sizeRaw: { x: size.x, y: size.y, z: size.z },
      triangles,
      guessedUnit: guessUnit(Math.max(size.x, size.y, size.z)),
      zUpDefault: false,
    },
  })
}

export async function finishMeshImport(
  name: string,
  buffer: ArrayBuffer,
  unit: SourceUnit,
  zUp: boolean,
  format: 'stl' | 'glb',
  mirrored = false,
) {
  const assetHash = await putAsset(new Blob([buffer], { type: 'application/octet-stream' }))
  const id = docActions().addMesh({
    assetHash,
    format,
    name: name.replace(/\.(stl|glb|gltf)$/i, ''),
    unitScale: UNIT_TO_FEET[unit],
    zUp,
    mirrored,
    transform: { x: 0, y: 0, rotation: 0, scale: 1 },
    // GLB ships its own materials — keep them by default
    styleMode: format === 'glb' ? 'original' : 'styled',
  })
  eph().set({ dialog: null, selection: { kind: 'mesh', id } })
}
