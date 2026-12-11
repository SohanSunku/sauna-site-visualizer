import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Line2 } from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import type { SceneEnv } from '../core/scene/environment'
import type { ImportedMesh, ProjectDoc, PropInstance, SketchEntity, Underlay } from '../core/doc/schema'
import { buildProp } from '../core/props/catalog'
import { SteamEmitter } from '../core/fx/steam'
import { tessellate } from '../core/geometry/polyline'
import { buildBody, std } from '../core/geometry/bodies'
import { getAsset } from '../core/assets/db'
import { parseStl, groundAndCenter, zUpToYUp } from '../core/assets/stl'
import { palette } from '../core/scene/palette'
import { useDoc } from './store'
import { useEphemeral, type Selection } from './ephemeral'
import { selectedLine, sketchLine } from './lineMaterials'

/**
 * Doc -> scene reconciler. Each entity type keeps a Map<id, {key, obj}>:
 * when the build key changes the object is rebuilt; cheap properties
 * (transforms, opacity) are applied in place every sync. No React involved.
 */

interface Entry {
  key: string
  obj: THREE.Object3D
}

export class Reconciler {
  private underlays = new Map<string, Entry>()
  private sketches = new Map<string, Entry>()
  private bodies = new Map<string, Entry>()
  private meshes = new Map<string, Entry>()
  private props = new Map<string, Entry>()
  /** parsed STL geometry keyed by assetHash — shared across rebuilds, never disposed */
  private geoCache = new Map<string, THREE.BufferGeometry>()
  /** parsed GLB prototypes (materials + geometry shared, cloned per instance) */
  private groupCache = new Map<string, THREE.Group>()
  /** steam emitters, one per imported sauna */
  private emitters = new Map<string, SteamEmitter>()

  constructor(private env: SceneEnv) {
    this.sync(useDoc.getState().doc)
    useDoc.subscribe((s, prev) => {
      if (s.doc !== prev.doc) this.sync(s.doc)
    })
    useEphemeral.subscribe((s, prev) => {
      if (s.selection !== prev.selection) this.applySelection(s.selection)
    })
    env.onFrame((dt) => {
      for (const e of this.emitters.values()) e.update(dt)
    })
  }

  private sync(doc: ProjectDoc) {
    this.syncCollection(
      this.underlays,
      this.env.underlayGroup,
      doc.underlays,
      (u) => `${u.rectifiedHash ?? u.assetHash}:${u.widthFt}:${u.aspect}:${u.grayscale}`,
      (u) => this.buildUnderlay(u),
      applyUnderlayProps,
    )
    this.syncCollection(
      this.sketches,
      this.env.sketchGroup,
      doc.sketch,
      (s) => `${s.rev}`,
      (s) => buildSketchObject(s),
    )
    this.syncCollection(
      this.bodies,
      this.env.bodyGroup,
      doc.bodies,
      // Content signature, not just rev: importing a different document whose
      // body ids and revs happen to match (generated docs do) would otherwise
      // reuse the old geometry. Bodies are few and tiny, so this is cheap.
      (b) => {
        const region = doc.sketch.find((s) => s.id === regionIdOf(b))
        return `${JSON.stringify(b)}:${region?.rev ?? 'x'}`
      },
      (b) => {
        const region = doc.sketch.find((s) => s.id === regionIdOf(b))
        return buildBody(b, region) ?? new THREE.Group()
      },
    )
    this.syncCollection(
      this.meshes,
      this.env.meshGroup,
      doc.meshes,
      (m) => `${m.assetHash}:${m.format}:${m.styleMode}:${m.accentColor ?? ''}:${m.zUp !== false}`,
      (m) => this.buildImportedMesh(m),
      (obj, m) => this.applyMeshTransform(obj, m),
    )
    this.syncCollection(
      this.props,
      this.env.propGroup,
      doc.props,
      (p) => `${p.catalogId}:${p.seed}`,
      (p) => buildProp(p.catalogId, p.seed) ?? new THREE.Group(),
      (obj, p) => this.applyPropTransform(obj, p),
    )
    this.syncSteam(doc)
    this.applySelection(useEphemeral.getState().selection)
  }

  /** one steam emitter above each imported sauna, tracking its position */
  private syncSteam(doc: ProjectDoc) {
    const seen = new Set<string>()
    for (const m of doc.meshes) {
      seen.add(m.id)
      let emitter = this.emitters.get(m.id)
      if (!emitter) {
        emitter = new SteamEmitter()
        this.emitters.set(m.id, emitter)
        this.env.scene.add(emitter.group)
      }
      let topLocal = this.geoCache.get(`${m.assetHash}:${m.zUp !== false}`)?.boundingBox?.max.y ?? 0
      if (m.format === 'glb') {
        topLocal = (this.groupCache.get(`${m.assetHash}:${m.zUp === true}`)?.userData.heightFt as number) ?? 0
      }
      const base = this.surfaceHeightAt(m.transform.x, m.transform.y) + (m.elevationFt ?? 0)
      emitter.group.position.set(
        m.transform.x,
        base + topLocal * m.unitScale * m.transform.scale - 0.3,
        -m.transform.y,
      )
      emitter.group.visible = doc.environment.steamEnabled && topLocal > 0
    }
    for (const [id, emitter] of this.emitters) {
      if (!seen.has(id)) {
        this.env.scene.remove(emitter.group)
        emitter.dispose()
        this.emitters.delete(id)
      }
    }
  }

  private syncCollection<T extends { id: string }>(
    cache: Map<string, Entry>,
    group: THREE.Group,
    items: T[],
    keyOf: (item: T) => string,
    build: (item: T) => THREE.Object3D,
    updateInPlace?: (obj: THREE.Object3D, item: T) => void,
  ) {
    const seen = new Set<string>()
    for (const item of items) {
      seen.add(item.id)
      const key = keyOf(item)
      let entry = cache.get(item.id)
      if (entry && entry.key !== key) {
        group.remove(entry.obj)
        disposeDeep(entry.obj)
        entry = undefined
      }
      if (!entry) {
        const obj = build(item)
        obj.userData.entityId = item.id
        group.add(obj)
        entry = { key, obj }
        cache.set(item.id, entry)
      }
      updateInPlace?.(entry.obj, item)
    }
    for (const [id, entry] of cache) {
      if (!seen.has(id)) {
        group.remove(entry.obj)
        disposeDeep(entry.obj)
        cache.delete(id)
      }
    }
  }

  // ------------------------------------------------------------ underlay

  private buildUnderlay(u: Underlay): THREE.Object3D {
    const group = new THREE.Group()
    const hash = u.rectifiedHash ?? u.assetHash
    getAsset(hash).then(async (blob) => {
      if (!blob) return
      // bail if a newer build replaced this group
      if (this.underlays.get(u.id)?.obj !== group) return
      // flip at decode time — UNPACK_FLIP_Y is not applied to ImageBitmap uploads
      const bmp = await createImageBitmap(blob, { imageOrientation: 'flipY' })
      if (this.underlays.get(u.id)?.obj !== group) {
        bmp.close()
        return
      }
      const tex = new THREE.Texture(bmp)
      tex.flipY = false
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 8
      tex.needsUpdate = true
      const w = u.widthFt
      const h = u.widthFt * u.aspect
      const geo = new THREE.PlaneGeometry(w, h)
      // honest depth: no polygonOffset — at grazing angles the offset used to
      // pull the photo over water/terrain that sits above it
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
      })
      if (u.grayscale) {
        mat.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <map_fragment>',
            `#include <map_fragment>
             float gray = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
             diffuseColor.rgb = vec3(gray);`,
          )
        }
      }
      const mesh = new THREE.Mesh(geo, mat)
      mesh.rotation.x = -Math.PI / 2
      mesh.userData.entityId = u.id
      mesh.userData.isUnderlay = true
      mesh.renderOrder = -10
      group.add(mesh)
      // group-level props may have arrived while loading
      applyUnderlayProps(group, u)
    })
    return group
  }

  // ------------------------------------------------------------ imported mesh

  private buildImportedMesh(m: ImportedMesh): THREE.Object3D {
    const group = new THREE.Group()
    // checkCurrent guards STALE async loads only — synchronous cache-hit
    // attaches happen before the entry is registered and must not be dropped
    if (m.format === 'glb') this.buildGlb(m, group)
    else this.buildStl(m, group)
    return group
  }

  private buildStl(m: ImportedMesh, group: THREE.Group) {
    const attach = (geo: THREE.BufferGeometry, checkCurrent: boolean) => {
      if (checkCurrent && this.meshes.get(m.id)?.obj !== group) return
      const mat =
        m.styleMode === 'styled'
          ? std(m.accentColor ?? palette.cedar, { roughness: 0.8 })
          : new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.7 })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData.entityId = m.id
      group.add(mesh)
    }
    const geoKey = `${m.assetHash}:${m.zUp !== false}`
    const cached = this.geoCache.get(geoKey)
    if (cached) {
      attach(cached, false)
    } else {
      getAsset(m.assetHash).then(async (blob) => {
        if (!blob) return
        const info = await parseStl(await blob.arrayBuffer())
        if (m.zUp !== false) zUpToYUp(info.geometry)
        groundAndCenter(info.geometry)
        info.geometry.computeBoundingBox()
        info.geometry.userData.cached = true
        this.geoCache.set(geoKey, info.geometry)
        attach(info.geometry, true)
        // geometry height is now known — reposition the steam emitter
        this.syncSteam(useDoc.getState().doc)
      })
    }
  }

  private buildGlb(m: ImportedMesh, group: THREE.Group) {
    const attach = (proto: THREE.Group, checkCurrent: boolean) => {
      if (checkCurrent && this.meshes.get(m.id)?.obj !== group) return
      const inst = proto.clone()
      inst.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          const mat = (Array.isArray(o.material) ? o.material[0] : o.material) as THREE.Material
          o.castShadow = !mat.transparent // glass shouldn't throw a solid shadow
          o.receiveShadow = true
          o.userData.entityId = m.id
          if (m.styleMode === 'styled') {
            o.material = std(m.accentColor ?? palette.cedar, { roughness: 0.8 })
          }
        }
      })
      group.add(inst)
    }
    const key = `${m.assetHash}:${m.zUp === true}`
    const cached = this.groupCache.get(key)
    if (cached) {
      attach(cached, false)
    } else {
      getAsset(m.assetHash).then(async (blob) => {
        if (!blob) return
        const gltf = await new GLTFLoader().parseAsync(await blob.arrayBuffer(), '')
        const proto = new THREE.Group()
        const scene = gltf.scene
        if (m.zUp === true) scene.rotation.x = -Math.PI / 2
        proto.add(scene)
        // ground + center, and protect shared resources from disposal
        const box = new THREE.Box3().setFromObject(proto)
        const c = box.getCenter(new THREE.Vector3())
        scene.position.sub(new THREE.Vector3(c.x, box.min.y, c.z))
        proto.userData.heightFt = box.max.y - box.min.y
        proto.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.geometry.userData.cached = true
            const mats = Array.isArray(o.material) ? o.material : [o.material]
            for (const mat of mats) (mat as THREE.Material).userData.shared = true
          }
        })
        this.groupCache.set(key, proto)
        attach(proto, true)
        this.syncSteam(useDoc.getState().doc)
      })
    }
  }

  /**
   * Position an imported sauna: auto-snap its base to the top of whatever it
   * sits on (deck, terrain, path — anything below ~8 ft), plus the manual
   * elevation offset.
   */
  private applyMeshTransform(obj: THREE.Object3D, m: ImportedMesh) {
    const base = m.snap === false ? 0 : this.surfaceHeightAt(m.transform.x, m.transform.y)
    obj.position.set(m.transform.x, base + (m.elevationFt ?? 0), -m.transform.y)
    obj.rotation.y = m.transform.rotation
    const s = m.unitScale * m.transform.scale
    // negative X scale mirrors; three flips face winding automatically
    obj.scale.set(m.mirrored ? -s : s, s, s)
  }

  private applyPropTransform(obj: THREE.Object3D, p: PropInstance) {
    const base = p.snap === false ? 0 : this.surfaceHeightAt(p.transform.x, p.transform.y)
    obj.position.set(p.transform.x, base, -p.transform.y)
    obj.rotation.y = p.transform.rotation
    obj.scale.setScalar(p.transform.scale)
  }

  private raycaster = new THREE.Raycaster()

  private surfaceHeightAt(x: number, y: number): number {
    this.raycaster.set(new THREE.Vector3(x, 100, -y), new THREE.Vector3(0, -1, 0))
    const hits = this.raycaster.intersectObjects(this.env.bodyGroup.children, true)
    let top = 0
    for (const h of hits) {
      // ignore roofs and walls — saunas sit on decks/terrain, not houses
      if (h.point.y < 8 && h.point.y > top) top = h.point.y
    }
    return top
  }

  // ------------------------------------------------------------ selection

  private applySelection(sel: Selection) {
    const selectedId = sel?.id
    for (const [id, entry] of this.sketches) {
      entry.obj.traverse((o) => {
        if (o instanceof Line2) o.material = id === selectedId ? selectedLine : sketchLine
      })
    }
    for (const map of [this.bodies, this.meshes]) {
      for (const [id, entry] of map) {
        const selected = id === selectedId
        entry.obj.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return
          const mats = Array.isArray(o.material) ? o.material : [o.material]
          for (const mat of mats) {
            if (mat instanceof THREE.MeshStandardMaterial) mat.emissive.set(selected ? 0x2b2015 : 0x000000)
          }
        })
      }
    }
    // prop materials are shared across instances — highlight with a scale pulse
    // stand-in instead: skip emissive, just no-op (selection shows in the panel)
  }
}

function regionIdOf(b: ProjectDoc['bodies'][number]): string {
  return 'regionId' in b ? b.regionId : b.entityId
}

function applyUnderlayProps(obj: THREE.Object3D, u: Underlay) {
  obj.position.set(u.transform.x, 0.01, -u.transform.y)
  obj.rotation.y = u.transform.rotation
  obj.visible = u.visible
  obj.traverse((o) => {
    if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) {
      o.material.opacity = u.opacity
    }
  })
}


export function buildSketchObject(e: SketchEntity): THREE.Object3D {
  const g = new THREE.Group()
  const pts = tessellate(e)
  if (pts.length < 2) return g

  const positions: number[] = []
  for (const p of pts) positions.push(p.x, 0.05, -p.y)
  if (e.closed) positions.push(pts[0].x, 0.05, -pts[0].y)
  const lineGeo = new LineGeometry()
  lineGeo.setPositions(positions)
  const line = new Line2(lineGeo, sketchLine)
  line.computeLineDistances()
  line.userData.entityId = e.id
  g.add(line)

  // transparent fill for closed regions: selectable + reads as a region
  if (e.closed && pts.length >= 3) {
    const shape = new THREE.Shape()
    pts.forEach((p, i) => (i === 0 ? shape.moveTo(p.x, p.y) : shape.lineTo(p.x, p.y)))
    shape.closePath()
    const fillGeo = new THREE.ShapeGeometry(shape)
    fillGeo.rotateX(-Math.PI / 2)
    const fill = new THREE.Mesh(
      fillGeo,
      new THREE.MeshBasicMaterial({ color: 0x4a76b8, transparent: true, opacity: 0.08, depthWrite: false }),
    )
    fill.position.y = 0.04
    fill.userData.entityId = e.id
    fill.userData.isRegionFill = true
    g.add(fill)
  }
  return g
}

function disposeDeep(obj: THREE.Object3D) {
  obj.traverse((o) => {
    if (o instanceof Line2) {
      o.geometry.dispose() // materials are shared, keep them
      return
    }
    if (o instanceof THREE.Mesh) {
      if (!o.geometry.userData.cached) o.geometry.dispose()
      // multi-material meshes (roof slabs: soffit / top / fascia) carry an array
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      for (const mat of mats as THREE.Material[]) {
        if (mat.userData?.shared) continue // prop palette materials are shared
        if (mat instanceof THREE.MeshBasicMaterial && mat.map) mat.map.dispose()
        mat.dispose()
      }
    }
  })
}
