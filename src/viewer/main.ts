import * as THREE from 'three'
import CameraControls from 'camera-controls'
import { SceneEnv, globalWind } from '../core/scene/environment'
import { applyPreset } from '../core/fx/presets'
import { Clouds } from '../core/fx/clouds'
import { parseSauna } from '../core/assets/pack'
import { listVersions } from '../core/doc/versions'
import type { ProjectDoc } from '../core/doc/schema'
import { buildSceneFromDoc } from './buildScene'

CameraControls.install({ THREE })

/**
 * Published-scene viewer (/v/:id). Orbit + ambient animation only — no
 * editing. Runs at 'lite' quality so phones opening the link stay smooth.
 */

const status = document.getElementById('status')!

async function boot() {
  const idMatch = location.pathname.match(/\/v\/([a-z0-9]+)/) ?? location.search.match(/[?&]id=([a-z0-9]+)/)
  if (!idMatch) {
    status.textContent = 'Missing scene id.'
    return
  }

  const res = await fetch(`/api/scene/${idMatch[1]}`)
  if (!res.ok) {
    status.textContent = 'This scene link is no longer available.'
    return
  }
  const bytes = new Uint8Array(await res.arrayBuffer())
  const { doc, assets } = parseSauna(bytes)

  const canvas = document.getElementById('view') as HTMLCanvasElement
  const env = new SceneEnv(canvas, 'lite')
  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 3000)
  // NOTE: env.activeCamera stays unset (nothing renders) until the camera is
  // framed below — avoids a flash of the default ground-level pose
  env.setSketchMode(false)

  const controls = new CameraControls(camera, canvas)
  controls.dollyToCursor = true
  controls.minPolarAngle = 0.05
  controls.maxPolarAngle = Math.PI / 2 - 0.02
  controls.minDistance = 10
  controls.maxDistance = 600
  env.onFrame((dt) => controls.update(dt))

  const resize = () => {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (!w || !h) return
    env.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  new ResizeObserver(resize).observe(canvas)
  resize()

  globalWind.value = doc.environment.windStrength
  env.setBiome(doc.environment.biome ?? 'forest')
  applyPreset(env, doc.environment.preset)
  const clouds = new Clouds()
  env.scene.add(clouds.group)
  env.onFrame((dt) => clouds.update(dt))

  // version staging: the doc's top-level scene plus any stored versions
  const versionList = listVersions(doc)
  const sceneForVersion = (id: string): ProjectDoc => {
    if (id === (doc.activeVersionId ?? 'v-main')) return doc
    const v = doc.versions?.find((x) => x.id === id)
    return v ? { ...doc, ...v.scene } : doc
  }

  let underlayMeshes: THREE.Object3D[] = []
  let disposeScene: (() => void) | null = null
  let currentVersion = versionList.findIndex((v) => v.active)

  const showVersion = async (index: number) => {
    disposeScene?.()
    const built = await buildSceneFromDoc(sceneForVersion(versionList[index].id), assets, env)
    underlayMeshes = built.underlayMeshes
    disposeScene = built.dispose
    underlayMeshes.forEach((m) => (m.visible = planVisible))
  }

  let planVisible = true
  await showVersion(currentVersion)
  status.remove()

  // ambient animation: slow orbit + version tour. On by default; any canvas
  // click/drag pauses it, and picking a version option turns it back on.
  // (declared before the rail below, which arms the tour synchronously)
  let animating = true
  env.onFrame((dt) => {
    // no controls.active guard — it reads true during the controls' own damped
    // motion, which was stalling the turntable; pointerdown pauses us instead
    if (animating) controls.azimuthAngle += dt * 0.09
  })
  canvas.addEventListener('pointerdown', () => (animating = false))

  const rail = document.getElementById('version-rail') as HTMLDivElement
  if (versionList.length > 1) {
    rail.style.display = 'flex'
    const buttons = versionList.map((v, i) => {
      const b = document.createElement('button')
      b.textContent = v.name
      b.onclick = () => {
        // picking an option re-arms the tour until the next canvas click/drag
        void select(i)
        startAuto()
      }
      rail.appendChild(b)
      return b
    })
    const highlight = () => buttons.forEach((b, i) => b.classList.toggle('on', i === currentVersion))
    highlight()

    let busy = false
    const select = async (index: number) => {
      if (busy || index === currentVersion) return
      busy = true
      // instant swap — the turntable keeps spinning, camera keeps its angle
      currentVersion = index
      await showVersion(currentVersion)
      highlight()
      busy = false
    }

    // auto-tour the versions until the visitor takes over
    let autoCycle: ReturnType<typeof setInterval> | null = null
    const startAuto = () => {
      animating = true
      if (!autoCycle) {
        autoCycle = setInterval(() => void select((currentVersion + 1) % versionList.length), 10000)
      }
    }
    const stopAuto = () => {
      animating = false
      if (autoCycle) {
        clearInterval(autoCycle)
        autoCycle = null
      }
    }
    startAuto()
    canvas.addEventListener('pointerdown', stopAuto)
  }

  // frame the scene from a pleasant 3/4 view
  const box = new THREE.Box3()
  for (const g of [env.bodyGroup, env.meshGroup, env.propGroup]) {
    const b = new THREE.Box3().setFromObject(g)
    if (!b.isEmpty()) box.union(b)
  }
  if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(100, 10, 100))
  const center = box.getCenter(new THREE.Vector3())
  const size = box.getSize(new THREE.Vector3())
  const d = Math.max(size.x, size.z) * 1.1 + 30
  controls.setLookAt(center.x + d * 0.7, d * 0.5, center.z + d * 0.7, center.x, 2, center.z, false)
  controls.update(0)
  env.activeCamera = camera // first rendered frame is already the framed view

  // HUD — dusk is the default mood
  let preset: 'day' | 'dusk' = 'dusk'
  applyPreset(env, preset)
  const dayBtn = document.getElementById('btn-daylight') as HTMLButtonElement
  dayBtn.textContent = 'Day'
  dayBtn.onclick = () => {
    preset = preset === 'day' ? 'dusk' : 'day'
    applyPreset(env, preset)
    dayBtn.textContent = preset === 'day' ? 'Dusk' : 'Day'
  }
  const planBtn = document.getElementById('btn-plan') as HTMLButtonElement
  if (!underlayMeshes.length && versionList.length <= 1) planBtn.remove()
  else planBtn.classList.add('on')
  planBtn.onclick = () => {
    planVisible = !planVisible
    underlayMeshes.forEach((m) => (m.visible = planVisible))
    planBtn.classList.toggle('on', planVisible)
  }
}

boot().catch((err) => {
  console.error(err)
  status.textContent = 'Something went wrong loading this scene.'
})
