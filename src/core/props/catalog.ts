import * as THREE from 'three'
import {
  makeBench,
  makeConifer,
  makeFirePit,
  makeLounger,
  makeOak,
  makePalm,
  makeRock,
  makeShrub,
  makeWaterTank,
} from './generators'

/**
 * Prop catalog + shared geometry cache. Seeds are bucketed so a species gets
 * a handful of shared variants; instances clone the cached group (geometry
 * and materials stay shared — the reconciler must not dispose them).
 */

export interface CatalogEntry {
  id: string
  label: string
  make: (seed: number) => THREE.Group
  variants: number
}

export const catalog: CatalogEntry[] = [
  { id: 'redwood', label: 'Redwood', make: (s) => makeConifer(s, { height: 42, lean: 0.02, redwood: true }), variants: 6 },
  { id: 'pine', label: 'Pine', make: (s) => makeConifer(s, { height: 24, lean: 0.05, redwood: false }), variants: 6 },
  { id: 'oak', label: 'Oak', make: makeOak, variants: 6 },
  { id: 'palm', label: 'Palm', make: makePalm, variants: 6 },
  { id: 'shrub', label: 'Shrub', make: makeShrub, variants: 6 },
  { id: 'rock', label: 'Rock', make: makeRock, variants: 5 },
  { id: 'waterTank', label: 'Water tank', make: makeWaterTank, variants: 1 },
  { id: 'bench', label: 'Bench', make: makeBench, variants: 1 },
  { id: 'lounger', label: 'Lounger', make: makeLounger, variants: 1 },
  { id: 'firePit', label: 'Fire pit', make: makeFirePit, variants: 1 },
]

const cache = new Map<string, THREE.Group>()

export function buildProp(catalogId: string, seed: number): THREE.Group | null {
  const entry = catalog.find((c) => c.id === catalogId)
  if (!entry) return null
  const variant = seed % entry.variants
  const key = `${catalogId}:${variant}`
  let proto = cache.get(key)
  if (!proto) {
    proto = entry.make(variant * 7919 + 13)
    proto.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.userData.cached = true
    })
    cache.set(key, proto)
  }
  const clone = proto.clone()
  clone.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true
      o.receiveShadow = true
    }
  })
  return clone
}
