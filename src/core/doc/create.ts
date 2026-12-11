import { nanoid } from 'nanoid'
import type { ProjectDoc } from './schema'

export function createEmptyDoc(name = 'Untitled Site'): ProjectDoc {
  const now = Date.now()
  return {
    version: 1,
    id: nanoid(10),
    name,
    createdAt: now,
    modifiedAt: now,
    underlays: [],
    sketch: [],
    bodies: [],
    props: [],
    meshes: [],
    environment: { preset: 'day', windStrength: 0.5, steamEnabled: true, northDeg: 0 },
    savedViews: [],
  }
}
