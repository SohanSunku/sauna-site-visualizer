import { create } from 'zustand'
import { temporal } from 'zundo'
import { produce } from 'immer'
import { nanoid } from 'nanoid'
import type { Body, ImportedMesh, ProjectDoc, PropInstance, SketchEntity, Underlay } from '../core/doc/schema'
import { createEmptyDoc } from '../core/doc/create'

/**
 * The undoable document store. Ephemeral editor state (tool, hover, previews)
 * lives in ephemeral.ts and is NOT here — undo must never touch it.
 */

interface DocStore {
  doc: ProjectDoc
  /** wholesale replace (load/import) */
  hydrate: (doc: ProjectDoc) => void
  update: (fn: (doc: ProjectDoc) => void) => void

  addSketchEntity: (e: Omit<SketchEntity, 'id' | 'rev'>) => string
  updateSketchEntity: (id: string, fn: (e: SketchEntity) => void) => void
  deleteSketchEntity: (id: string) => void

  addBody: (b: DistributiveOmit<Body, 'id' | 'rev'>) => string
  updateBody: (id: string, fn: (b: Body) => void) => void
  deleteBody: (id: string) => void

  addUnderlay: (u: Omit<Underlay, 'id' | 'rev'>) => string
  updateUnderlay: (id: string, fn: (u: Underlay) => void) => void
  deleteUnderlay: (id: string) => void

  addMesh: (m: Omit<ImportedMesh, 'id' | 'rev'>) => string
  updateMesh: (id: string, fn: (m: ImportedMesh) => void) => void
  deleteMesh: (id: string) => void

  addProp: (p: Omit<PropInstance, 'id' | 'rev'>) => string
  updateProp: (id: string, fn: (p: PropInstance) => void) => void
  deleteProp: (id: string) => void
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never

export const useDoc = create<DocStore>()(
  temporal(
    (set) => {
      const mutate = (fn: (doc: ProjectDoc) => void) =>
        set((state) => ({
          doc: produce(state.doc, (draft) => {
            fn(draft)
            draft.modifiedAt = Date.now()
          }),
        }))

      return {
        doc: createEmptyDoc(),
        hydrate: (doc) => set({ doc }),
        update: mutate,

        addSketchEntity: (e) => {
          const id = nanoid(8)
          mutate((d) => d.sketch.push({ ...e, id, rev: 0 }))
          return id
        },
        updateSketchEntity: (id, fn) =>
          mutate((d) => {
            const e = d.sketch.find((s) => s.id === id)
            if (e) {
              fn(e)
              e.rev++
            }
          }),
        deleteSketchEntity: (id) =>
          mutate((d) => {
            d.sketch = d.sketch.filter((s) => s.id !== id)
            d.bodies = d.bodies.filter((b) => !('regionId' in b && b.regionId === id))
          }),

        addBody: (b) => {
          const id = nanoid(8)
          mutate((d) => d.bodies.push({ ...b, id, rev: 0 } as Body))
          return id
        },
        updateBody: (id, fn) =>
          mutate((d) => {
            const b = d.bodies.find((x) => x.id === id)
            if (b) {
              fn(b)
              b.rev++
            }
          }),
        deleteBody: (id) => mutate((d) => (d.bodies = d.bodies.filter((b) => b.id !== id))),

        addUnderlay: (u) => {
          const id = nanoid(8)
          mutate((d) => d.underlays.push({ ...u, id, rev: 0 }))
          return id
        },
        updateUnderlay: (id, fn) =>
          mutate((d) => {
            const u = d.underlays.find((x) => x.id === id)
            if (u) {
              fn(u)
              u.rev++
            }
          }),
        deleteUnderlay: (id) => mutate((d) => (d.underlays = d.underlays.filter((u) => u.id !== id))),

        addMesh: (m) => {
          const id = nanoid(8)
          mutate((d) => d.meshes.push({ ...m, id, rev: 0 }))
          return id
        },
        updateMesh: (id, fn) =>
          mutate((d) => {
            const m = d.meshes.find((x) => x.id === id)
            if (m) {
              fn(m)
              m.rev++
            }
          }),
        deleteMesh: (id) => mutate((d) => (d.meshes = d.meshes.filter((m) => m.id !== id))),

        addProp: (p) => {
          const id = nanoid(8)
          mutate((d) => d.props.push({ ...p, id, rev: 0 }))
          return id
        },
        updateProp: (id, fn) =>
          mutate((d) => {
            const p = d.props.find((x) => x.id === id)
            if (p) {
              fn(p)
              p.rev++
            }
          }),
        deleteProp: (id) => mutate((d) => (d.props = d.props.filter((p) => p.id !== id))),
      }
    },
    {
      partialize: (s) => ({ doc: s.doc }),
      limit: 100,
      equality: (a, b) => a.doc === b.doc,
    },
  ),
)

export const docActions = () => useDoc.getState()

export function undo() {
  useDoc.temporal.getState().undo()
}
export function redo() {
  useDoc.temporal.getState().redo()
}
/** wrap a drag gesture so it lands as a single undo step */
export function withGesture<T>(fn: () => T): T {
  const t = useDoc.temporal.getState()
  t.pause()
  try {
    return fn()
  } finally {
    t.resume()
  }
}

// ---------------------------------------------------------------- autosave

let saveTimer: ReturnType<typeof setTimeout> | null = null

export function startAutosave() {
  useDoc.subscribe((state, prev) => {
    if (state.doc === prev.doc) return
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      // dynamic import avoids a store <-> projects cycle at module init
      void import('./projects').then(({ saveCurrentProject }) =>
        saveCurrentProject(state.doc).catch(console.error),
      )
    }, 1000)
  })
}

export async function loadAutosaved(): Promise<boolean> {
  const { loadLastProject } = await import('./projects')
  return loadLastProject()
}
