import { zipSync, unzipSync, strToU8, strFromU8, type Zippable } from 'fflate'
import type { ProjectDoc } from '../doc/schema'
import { getAsset, putAsset } from './db'

/**
 * .sauna file = zip of doc.json + assets/{sha256}. The same payload is
 * downloaded as a backup and uploaded by publish.
 */

export function collectAssetHashes(doc: ProjectDoc): string[] {
  const hashes = new Set<string>()
  const scenes = [doc, ...(doc.versions ?? []).map((v) => v.scene)]
  for (const s of scenes) {
    for (const u of s.underlays) {
      hashes.add(u.assetHash)
      if (u.rectifiedHash) hashes.add(u.rectifiedHash)
    }
    for (const m of s.meshes) hashes.add(m.assetHash)
  }
  return [...hashes]
}

export async function exportSauna(doc: ProjectDoc): Promise<Blob> {
  const files: Zippable = {
    // JSON compresses well; binary assets are stored raw for speed
    'doc.json': [strToU8(JSON.stringify(doc)), { level: 6 }],
  }
  for (const hash of collectAssetHashes(doc)) {
    const blob = await getAsset(hash)
    if (blob) files[`assets/${hash}`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }]
  }
  const zipped = zipSync(files)
  return new Blob([zipped.slice().buffer as ArrayBuffer], { type: 'application/octet-stream' })
}

/** parse a .sauna zip without touching IndexedDB (used by the viewer) */
export function parseSauna(bytes: Uint8Array): { doc: ProjectDoc; assets: Map<string, Blob> } {
  const files = unzipSync(bytes)
  const docFile = files['doc.json']
  if (!docFile) throw new Error('not a .sauna file (missing doc.json)')
  const doc = JSON.parse(strFromU8(docFile)) as ProjectDoc
  const assets = new Map<string, Blob>()
  for (const [name, data] of Object.entries(files)) {
    if (name.startsWith('assets/')) {
      assets.set(name.slice('assets/'.length), new Blob([data.slice().buffer as ArrayBuffer]))
    }
  }
  return { doc, assets }
}

/** import into the editor: store assets in IndexedDB, return the doc */
export async function importSauna(file: Blob): Promise<ProjectDoc> {
  const { doc, assets } = parseSauna(new Uint8Array(await file.arrayBuffer()))
  for (const blob of assets.values()) await putAsset(blob)
  return doc
}
