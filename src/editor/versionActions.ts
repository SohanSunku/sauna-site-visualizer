import { nanoid } from 'nanoid'
import { applyScene, extractScene, nextVersionName } from '../core/doc/versions'
import { useDoc } from './store'
import { eph } from './ephemeral'

/**
 * Version staging: each version is a full duplicate of the scene, so a
 * project can be shown with different saunas (or layouts) per version.
 * All operations are tracked doc updates — switching is undoable.
 */

export function createVersion() {
  useDoc.getState().update((doc) => {
    // stash the current scene under its own identity…
    const currentId = doc.activeVersionId ?? 'v-main'
    const currentName = doc.activeVersionName ?? 'V1'
    doc.versions = doc.versions ?? []
    doc.versions.push({
      id: currentId,
      name: currentName,
      scene: JSON.parse(JSON.stringify(extractScene(doc))),
    })
    // …and keep working in the new duplicate
    doc.activeVersionId = nanoid(8)
    doc.activeVersionName = nextVersionName(doc)
  })
  eph().set({ selection: null })
}

export function switchVersion(id: string) {
  useDoc.getState().update((doc) => {
    const target = doc.versions?.find((v) => v.id === id)
    if (!target) return
    doc.versions = (doc.versions ?? []).filter((v) => v.id !== id)
    doc.versions.push({
      id: doc.activeVersionId ?? 'v-main',
      name: doc.activeVersionName ?? 'V1',
      scene: JSON.parse(JSON.stringify(extractScene(doc))),
    })
    applyScene(doc, target.scene)
    doc.activeVersionId = target.id
    doc.activeVersionName = target.name
  })
  eph().set({ selection: null })
}

export function deleteVersion(id: string) {
  useDoc.getState().update((doc) => {
    doc.versions = (doc.versions ?? []).filter((v) => v.id !== id)
  })
}
