import type { ProjectDoc, SceneSnapshot } from './schema'

/**
 * Version helpers: a project's active scene lives in the doc's top-level
 * fields; other versions are full snapshots in doc.versions. Shared by the
 * editor (switching) and the viewer (cycling).
 */

export function extractScene(doc: ProjectDoc): SceneSnapshot {
  return {
    underlays: doc.underlays,
    sketch: doc.sketch,
    bodies: doc.bodies,
    props: doc.props,
    meshes: doc.meshes,
    environment: doc.environment,
  }
}

export function applyScene(doc: ProjectDoc, scene: SceneSnapshot): void {
  doc.underlays = scene.underlays
  doc.sketch = scene.sketch
  doc.bodies = scene.bodies
  doc.props = scene.props
  doc.meshes = scene.meshes
  doc.environment = scene.environment
}

export interface VersionInfo {
  id: string
  name: string
  active: boolean
}

export function listVersions(doc: ProjectDoc): VersionInfo[] {
  const active: VersionInfo = {
    id: doc.activeVersionId ?? 'v-main',
    name: doc.activeVersionName ?? 'V1',
    active: true,
  }
  const rest = (doc.versions ?? []).map((v) => ({ id: v.id, name: v.name, active: false }))
  return [active, ...rest].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

export function nextVersionName(doc: ProjectDoc): string {
  const names = new Set(listVersions(doc).map((v) => v.name))
  for (let i = 2; i < 100; i++) {
    if (!names.has(`V${i}`)) return `V${i}`
  }
  return `V${Date.now() % 1000}`
}
