import * as THREE from 'three'
import { SceneEnv, globalWind } from '../core/scene/environment'
import { CameraRig } from '../core/scene/cameraRig'
import { setShadowExtent } from '../core/scene/environment'
import { Clouds } from '../core/fx/clouds'
import { applyPreset } from '../core/fx/presets'
import { Reconciler } from './reconciler'
import { ToolManager } from './tools/ToolManager'
import { makeSelectTool } from './tools/select'
import { makeRectTool } from './tools/rect'
import { makeLineTool } from './tools/line'
import { makeArcTool } from './tools/arc'
import { makeMeasureTool } from './tools/measure'
import { makeCalibrateTool } from './tools/calibrate'
import { makePlacePropTool } from './tools/placeProp'
import { setLineResolution } from './lineMaterials'
import { startAutosave, loadAutosaved, undo, redo, useDoc } from './store'
import { useEphemeral, type ToolId } from './ephemeral'

/**
 * Editor singleton: owns the scene, camera rig, reconciler and tools.
 * React renders UI chrome around it and calls into this module.
 */

export interface Editor {
  env: SceneEnv
  rig: CameraRig
  tools: ToolManager
  activate(id: ToolId): void
  toggleMode(): void
  fitView(): void
  enterPresent(): void
  exitPresent(): void
  /** hi-res PNG of the current view */
  captureScreenshot(): Promise<Blob | null>
}

let editor: Editor | null = null

export function getEditor(): Editor {
  if (!editor) throw new Error('editor not initialized')
  return editor
}

export async function initEditor(canvas: HTMLCanvasElement): Promise<Editor> {
  if (editor) return editor

  const env = new SceneEnv(canvas)
  const rig = new CameraRig(env, canvas)
  new Reconciler(env)
  const tools = new ToolManager(env, rig, canvas)
  tools.register(makeSelectTool())
  tools.register(makeRectTool())
  tools.register(makeLineTool())
  tools.register(makeArcTool())
  tools.register(makeMeasureTool())
  tools.register(makeCalibrateTool())
  tools.register(makePlacePropTool())
  tools.activate('select')

  const resize = () => {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (w === 0 || h === 0) return
    env.setSize(w, h)
    rig.setSize(w, h)
    setLineResolution(w, h)
  }
  new ResizeObserver(resize).observe(canvas)
  resize()

  // keep the sun's shadow box wrapped around the built scene
  useDoc.subscribe(() => scheduleShadowFit(env))

  // ambient: clouds drift, wind strength + lighting preset follow the doc
  const clouds = new Clouds()
  env.scene.add(clouds.group)
  env.onFrame((dt) => clouds.update(dt))
  const syncEnvironment = () => {
    const e = useDoc.getState().doc.environment
    globalWind.value = e.windStrength
    env.setBiome(e.biome ?? 'forest')
    applyPreset(env, e.preset)
  }
  syncEnvironment()
  useDoc.subscribe((s, prev) => {
    if (s.doc.environment !== prev.doc.environment) syncEnvironment()
  })

  // present mode: slow auto-orbit while the user isn't dragging
  env.onFrame((dt) => {
    const s = useEphemeral.getState()
    if (s.present && rig.mode === 'design' && !rig.controls.active) {
      rig.controls.azimuthAngle += dt * 0.06
    }
  })
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && useEphemeral.getState().present) {
      useEphemeral.getState().set({ present: false })
    }
  })

  window.addEventListener('keydown', onKeydown)
  // Shift = pan modifier for trackpads (no middle button)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Shift') rig.setShift(true)
  })
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift') rig.setShift(false)
  })
  window.addEventListener('blur', () => rig.setShift(false))

  editor = {
    env,
    rig,
    tools,
    activate: (id) => tools.activate(id),
    toggleMode: () => {
      // optimistic flip so the pill responds instantly; reconcile after the animation
      const next = rig.mode === 'sketch' ? 'design' : 'sketch'
      useEphemeral.getState().set({ mode: next })
      void rig.toggle().then((mode) => useEphemeral.getState().set({ mode }))
    },
    fitView: () => {
      const box = new THREE.Box3()
      for (const g of [env.bodyGroup, env.meshGroup, env.underlayGroup, env.sketchGroup]) {
        const b = new THREE.Box3().setFromObject(g)
        if (!b.isEmpty()) box.union(b)
      }
      if (!box.isEmpty()) void rig.fit(box)
    },
    enterPresent: () => {
      if (rig.mode === 'sketch') editor?.toggleMode()
      useEphemeral.getState().set({ present: true, selection: null })
      document.documentElement.requestFullscreen?.().catch(() => {})
    },
    exitPresent: () => {
      useEphemeral.getState().set({ present: false })
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    },
    captureScreenshot: async () => {
      const prev = env.renderer.getPixelRatio()
      const hi = Math.min(3, prev * 2)
      env.renderer.setPixelRatio(hi)
      env.setSize(canvas.clientWidth, canvas.clientHeight)
      env.renderOnce()
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
      env.renderer.setPixelRatio(prev)
      env.setSize(canvas.clientWidth, canvas.clientHeight)
      return blob
    },
  }

  // dev console handle
  ;(window as unknown as { __editor: Editor }).__editor = editor

  // editor is live (keys work) while the last project hydrates
  await loadAutosaved()
  startAutosave()
  return editor
}

let shadowTimer: ReturnType<typeof setTimeout> | null = null
function scheduleShadowFit(env: SceneEnv) {
  if (shadowTimer) clearTimeout(shadowTimer)
  shadowTimer = setTimeout(() => {
    const box = new THREE.Box3()
    for (const g of [env.bodyGroup, env.meshGroup]) {
      const b = new THREE.Box3().setFromObject(g)
      if (!b.isEmpty()) box.union(b)
    }
    if (box.isEmpty()) return
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    const half = Math.max(60, Math.max(size.x, size.z) * 0.75 + 20)
    env.sun.target.position.copy(center)
    env.sun.position.set(center.x + 60, 90, center.z + 40)
    setShadowExtent(env.sun, half)
  }, 500)
}

function onKeydown(e: KeyboardEvent) {
  const target = e.target as HTMLElement
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return
  const ed = editor
  if (!ed) return

  // present mode swallows everything except exit + day/dusk
  if (useEphemeral.getState().present) {
    if (e.key === 'Escape') ed.exitPresent()
    return
  }

  // tool-first routing (Esc escalation etc.)
  if (ed.tools.handleKey(e)) {
    e.preventDefault()
    return
  }

  const mod = e.metaKey || e.ctrlKey
  if (mod && e.key === 'z') {
    e.preventDefault()
    e.shiftKey ? redo() : undo()
    return
  }
  switch (e.key) {
    case ' ':
      e.preventDefault()
      ed.toggleMode()
      break
    case 'ArrowLeft':
      e.preventDefault()
      ed.rig.pan(-0.12, 0)
      break
    case 'ArrowRight':
      e.preventDefault()
      ed.rig.pan(0.12, 0)
      break
    case 'ArrowUp':
      e.preventDefault()
      ed.rig.pan(0, -0.12)
      break
    case 'ArrowDown':
      e.preventDefault()
      ed.rig.pan(0, 0.12)
      break
    case 'f':
    case 'F':
      ed.fitView()
      break
    case 'l':
    case 'L':
      ed.activate('line')
      break
    case 'a':
    case 'A':
      ed.activate('arc')
      break
    case 'm':
    case 'M':
      ed.activate('measure')
      break
    case 'r':
    case 'R':
      // R is rotate in select tool (handled there); otherwise rect tool
      ed.activate('rect')
      break
    case 'v':
    case 'V':
      ed.activate('select')
      break
    case 'g':
    case 'G':
      ed.tools.gridSnap = !ed.tools.gridSnap
      break
    case 'x':
    case 'X': {
      const doc = useDoc.getState().doc
      const u = doc.underlays[0]
      if (u) useDoc.getState().updateUnderlay(u.id, (ul) => (ul.visible = !ul.visible))
      break
    }
  }
}
