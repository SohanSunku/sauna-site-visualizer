import { openDB, type IDBPDatabase } from 'idb'

/**
 * Local-first persistence: content-addressed blobs (photos, STLs) plus a kv
 * store used for doc autosave.
 */

let dbPromise: Promise<IDBPDatabase> | null = null

function db() {
  if (!dbPromise) {
    dbPromise = openDB('sauna-visualizer', 1, {
      upgrade(d) {
        d.createObjectStore('assets')
        d.createObjectStore('kv')
      },
    })
    // resist storage eviction; fire and forget
    navigator.storage?.persist?.().catch(() => {})
  }
  return dbPromise
}

export async function sha256(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', buf)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** store a blob, return its hash (no-op if already present) */
export async function putAsset(blob: Blob): Promise<string> {
  const hash = await sha256(blob)
  const d = await db()
  const existing = await d.getKey('assets', hash)
  if (existing === undefined) await d.put('assets', blob, hash)
  return hash
}

export async function getAsset(hash: string): Promise<Blob | undefined> {
  return (await db()).get('assets', hash)
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  await (await db()).put('kv', value, key)
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await db()).get('kv', key)
}
