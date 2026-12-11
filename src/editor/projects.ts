import { nanoid } from 'nanoid'
import type { ProjectDoc } from '../core/doc/schema'
import { createEmptyDoc } from '../core/doc/create'
import { kvGet, kvSet } from '../core/assets/db'
import { useDoc } from './store'

/**
 * Multi-project persistence: each project autosaves under project:{id};
 * a small index powers the Projects menu. One client site per project.
 */

export interface ProjectMeta {
  id: string
  name: string
  modifiedAt: number
}

const INDEX_KEY = 'projects:index'
const CURRENT_KEY = 'projects:current'

export async function listProjects(): Promise<ProjectMeta[]> {
  const index = (await kvGet<ProjectMeta[]>(INDEX_KEY)) ?? []
  return index.sort((a, b) => b.modifiedAt - a.modifiedAt)
}

export async function saveCurrentProject(doc: ProjectDoc): Promise<void> {
  await kvSet(`project:${doc.id}`, JSON.parse(JSON.stringify(doc)))
  await kvSet(CURRENT_KEY, doc.id)
  const index = (await kvGet<ProjectMeta[]>(INDEX_KEY)) ?? []
  const entry = { id: doc.id, name: doc.name, modifiedAt: doc.modifiedAt }
  const i = index.findIndex((p) => p.id === doc.id)
  if (i >= 0) index[i] = entry
  else index.push(entry)
  await kvSet(INDEX_KEY, index)
}

export async function openProject(id: string): Promise<boolean> {
  const doc = await kvGet<ProjectDoc>(`project:${id}`)
  if (!doc) return false
  useDoc.getState().hydrate(doc)
  useDoc.temporal.getState().clear()
  await kvSet(CURRENT_KEY, id)
  return true
}

export async function loadLastProject(): Promise<boolean> {
  const id = await kvGet<string>(CURRENT_KEY)
  if (id && (await openProject(id))) return true
  // migrate the legacy single-doc autosave if present
  const legacy = await kvGet<ProjectDoc>('doc:current')
  if (legacy && legacy.version === 1) {
    useDoc.getState().hydrate(legacy)
    useDoc.temporal.getState().clear()
    await saveCurrentProject(legacy)
    return true
  }
  return false
}

export function newProject(name = 'Untitled Site') {
  const doc = createEmptyDoc(name)
  useDoc.getState().hydrate(doc)
  useDoc.temporal.getState().clear()
  void saveCurrentProject(doc)
}

export function duplicateCurrent() {
  const doc = JSON.parse(JSON.stringify(useDoc.getState().doc)) as ProjectDoc
  doc.id = nanoid(10)
  doc.name = `${doc.name} copy`
  doc.modifiedAt = Date.now()
  useDoc.getState().hydrate(doc)
  useDoc.temporal.getState().clear()
  void saveCurrentProject(doc)
}

export async function deleteProject(id: string): Promise<void> {
  const index = (await kvGet<ProjectMeta[]>(INDEX_KEY)) ?? []
  await kvSet(INDEX_KEY, index.filter((p) => p.id !== id))
  await kvSet(`project:${id}`, null)
}
