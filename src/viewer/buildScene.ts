import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { ProjectDoc } from '../core/doc/schema'
import type { SceneEnv } from '../core/scene/environment'
import { buildBody, std } from '../core/geometry/bodies'
import { buildProp } from '../core/props/catalog'
import { parseStl, groundAndCenter, zUpToYUp } from '../core/assets/stl'
import { SteamEmitter } from '../core/fx/steam'
import { palette } from '../core/scene/palette'

/**
 * Viewer-side scene construction: same core builders as the editor, but fed
 * from the .sauna zip's asset map instead of IndexedDB, and with no editing
 * concerns. Returns handles for the HUD toggles.
 */
export async function buildSceneFromDoc(
  doc: ProjectDoc,
  assets: Map<string, Blob>,
  env: SceneEnv,
): Promise<{ underlayMeshes: THREE.Object3D[]; dispose: () => void }> {
  const frameUnsubs: (() => void)[] = []
  const emitterGroups: THREE.Object3D[] = []
  // bodies
  for (const body of doc.bodies) {
    const regionId = 'regionId' in body ? body.regionId : body.entityId
    const region = doc.sketch.find((s) => s.id === regionId)
    const obj = buildBody(body, region)
    if (obj) env.bodyGroup.add(obj)
  }

  // props (positioned after bodies exist so they can snap onto them)
  const propEntries: { obj: THREE.Object3D; p: (typeof doc.props)[number] }[] = []
  for (const p of doc.props) {
    const obj = buildProp(p.catalogId, p.seed)
    if (!obj) continue
    obj.rotation.y = p.transform.rotation
    obj.scale.setScalar(p.transform.scale)
    env.propGroup.add(obj)
    propEntries.push({ obj, p })
  }

  // snap bases to whatever body surface sits below (deck, terrain, path)
  const raycaster = new THREE.Raycaster()
  const surfaceHeightAt = (x: number, y: number): number => {
    raycaster.set(new THREE.Vector3(x, 100, -y), new THREE.Vector3(0, -1, 0))
    let top = 0
    for (const h of raycaster.intersectObjects(env.bodyGroup.children, true)) {
      if (h.point.y < 8 && h.point.y > top) top = h.point.y
    }
    return top
  }

  for (const { obj, p } of propEntries) {
    const base = p.snap === false ? 0 : surfaceHeightAt(p.transform.x, p.transform.y)
    obj.position.set(p.transform.x, base, -p.transform.y)
  }

  for (const m of doc.meshes) {
    const blob = assets.get(m.assetHash)
    if (!blob) continue
    const group = new THREE.Group()
    let heightLocal = 0

    if (m.format === 'glb') {
      const gltf = await new GLTFLoader().parseAsync(await blob.arrayBuffer(), '')
      const scene = gltf.scene
      if (m.zUp === true) scene.rotation.x = -Math.PI / 2
      group.add(scene)
      const box = new THREE.Box3().setFromObject(group)
      const c = box.getCenter(new THREE.Vector3())
      scene.position.sub(new THREE.Vector3(c.x, box.min.y, c.z))
      heightLocal = box.max.y - box.min.y
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          const mat = (Array.isArray(o.material) ? o.material[0] : o.material) as THREE.Material
          o.castShadow = !mat.transparent
          o.receiveShadow = true
          if (m.styleMode === 'styled') o.material = std(m.accentColor ?? palette.cedar, { roughness: 0.8 })
        }
      })
    } else {
      const info = await parseStl(await blob.arrayBuffer())
      if (m.zUp !== false) zUpToYUp(info.geometry)
      groundAndCenter(info.geometry)
      info.geometry.computeBoundingBox()
      heightLocal = info.geometry.boundingBox!.max.y
      const mat =
        m.styleMode === 'styled'
          ? std(m.accentColor ?? palette.cedar, { roughness: 0.8 })
          : new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.7 })
      const mesh = new THREE.Mesh(info.geometry, mat)
      mesh.castShadow = true
      mesh.receiveShadow = true
      group.add(mesh)
    }

    const base = (m.snap === false ? 0 : surfaceHeightAt(m.transform.x, m.transform.y)) + (m.elevationFt ?? 0)
    group.position.set(m.transform.x, base, -m.transform.y)
    group.rotation.y = m.transform.rotation
    const s = m.unitScale * m.transform.scale
    group.scale.set(m.mirrored ? -s : s, s, s)
    env.meshGroup.add(group)

    if (doc.environment.steamEnabled) {
      const emitter = new SteamEmitter()
      const top = base + heightLocal * m.unitScale * m.transform.scale
      emitter.group.position.set(m.transform.x, top - 0.3, -m.transform.y)
      env.scene.add(emitter.group)
      emitterGroups.push(emitter.group)
      frameUnsubs.push(env.onFrame((dt) => emitter.update(dt)))
    }
  }

  // underlay: loaded but hidden by default (large texture; "Plan" toggles it)
  const underlayMeshes: THREE.Object3D[] = []
  for (const u of doc.underlays) {
    const blob = assets.get(u.rectifiedHash ?? u.assetHash)
    if (!blob) continue
    const bmp = await createImageBitmap(blob, { imageOrientation: 'flipY' })
    const tex = new THREE.Texture(bmp)
    tex.flipY = false
    tex.colorSpace = THREE.SRGBColorSpace
    tex.needsUpdate = true
    const geo = new THREE.PlaneGeometry(u.widthFt, u.widthFt * u.aspect)
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: u.opacity,
      depthWrite: false,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(u.transform.x, 0.01, -u.transform.y)
    mesh.rotation.z = u.transform.rotation
    mesh.renderOrder = -10
    mesh.visible = true // plan shown by default; the HUD "Plan" button toggles it
    env.underlayGroup.add(mesh)
    underlayMeshes.push(mesh)
  }

  const dispose = () => {
    for (const un of frameUnsubs) un()
    for (const g of emitterGroups) env.scene.remove(g)
    for (const group of [env.bodyGroup, env.propGroup, env.meshGroup, env.underlayGroup]) {
      while (group.children.length) group.remove(group.children[0])
    }
  }

  return { underlayMeshes, dispose }
}
