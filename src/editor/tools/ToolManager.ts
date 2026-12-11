import * as THREE from 'three'
import type { SceneEnv } from '../../core/scene/environment'
import type { CameraRig } from '../../core/scene/cameraRig'
import type { Pt2 } from '../../core/doc/schema'
import { SnapEngine, type SnapResult } from '../snap/engine'
import { eph, useEphemeral, type DimField, type ToolId } from '../ephemeral'

/**
 * Tool state machine. Tools receive a ToolCtx with ground-plane picking,
 * snapping, scene raycasting, a preview group and the inline dim-input API;
 * they mutate the doc via store actions.
 */

export interface PickHit {
  entityId: string
  kind: 'sketch' | 'body' | 'mesh' | 'prop' | 'underlay'
  point: THREE.Vector3
}

export interface ToolCtx {
  env: SceneEnv
  rig: CameraRig
  /** doc-plane point (feet) under the pointer, or null if ray misses */
  groundPoint(e: PointerEvent): Pt2 | null
  /**
   * snapped point under the pointer. Updates the on-screen snap indicator.
   * Pass anchor to enable Shift-ortho locking from that point.
   */
  snap(e: PointerEvent, opts?: { anchor?: Pt2 }): SnapResult | null
  /** world -> client px, for hit-testing UI-ish things like "near first vertex" */
  toScreen(p: Pt2): { x: number; y: number }
  /** raycast pickable scene objects */
  pick(e: PointerEvent): PickHit | null
  preview: THREE.Group
  clearPreview(): void
  /** open the typed-dimension popover */
  openDimInput(req: { clientX: number; clientY: number; fields: DimField[]; onCommit: (v: Record<string, number>) => void }): void
  closeDimInput(): void
}

export interface Tool {
  id: ToolId
  hint: string
  onEnter?(ctx: ToolCtx): void
  onExit?(ctx: ToolCtx): void
  onPointerDown?(e: PointerEvent, ctx: ToolCtx): void
  onPointerMove?(e: PointerEvent, ctx: ToolCtx): void
  onPointerUp?(e: PointerEvent, ctx: ToolCtx): void
  onDoubleClick?(e: PointerEvent, ctx: ToolCtx): void
  /** return true if the key was consumed */
  onKey?(e: KeyboardEvent, ctx: ToolCtx): boolean
}

export class ToolManager {
  private tools = new Map<ToolId, Tool>()
  private active: Tool | null = null
  readonly ctx: ToolCtx
  readonly snapEngine: SnapEngine

  gridSnap = true
  gridSizeFt = 0.5

  constructor(env: SceneEnv, rig: CameraRig, canvas: HTMLCanvasElement) {
    const raycaster = new THREE.Raycaster()
    // make fat lines pickable with a sane threshold
    raycaster.params.Line2 = { threshold: 6 }
    this.snapEngine = new SnapEngine(() => rig.camera, canvas)

    const ndc = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect()
      return new THREE.Vector2(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        -((e.clientY - r.top) / r.height) * 2 + 1,
      )
    }
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

    this.ctx = {
      env,
      rig,
      groundPoint: (e) => {
        raycaster.setFromCamera(ndc(e), rig.camera)
        const hit = new THREE.Vector3()
        if (!raycaster.ray.intersectPlane(plane, hit)) return null
        return { x: hit.x, y: -hit.z }
      },
      snap: (e, opts) => {
        const raw = this.ctx.groundPoint(e)
        if (!raw) {
          eph().set({ snap: null })
          return null
        }
        const result = this.snapEngine.compute(
          raw,
          { x: e.clientX, y: e.clientY },
          {
            anchor: opts?.anchor,
            ortho: e.shiftKey,
            gridSnap: this.gridSnap,
            gridSizeFt: this.gridSizeFt,
          },
        )
        if (result.kind && result.kind !== 'grid') {
          const s = this.snapEngine.toScreen(result.point)
          eph().set({ snap: { clientX: s.x, clientY: s.y, kind: result.kind } })
        } else {
          eph().set({ snap: null })
        }
        return result
      },
      toScreen: (p) => this.snapEngine.toScreen(p),
      pick: (e) => {
        raycaster.setFromCamera(ndc(e), rig.camera)
        // gather hits from every pickable group and choose by DISTANCE — a
        // sauna in front of a deck must win even though decks come "first"
        interface Cand {
          entityId: string
          kind: 'sketch' | 'body' | 'mesh' | 'prop'
          point: THREE.Vector3
          distance: number
        }
        const cands: Cand[] = []
        for (const [group, kind] of [
          [env.sketchGroup, 'sketch'],
          [env.bodyGroup, 'body'],
          [env.meshGroup, 'mesh'],
          [env.propGroup, 'prop'],
        ] as const) {
          for (const h of raycaster.intersectObjects(group.children, true)) {
            let o: THREE.Object3D | null = h.object
            while (o && !o.userData.entityId) o = o.parent
            if (o?.userData.entityId) {
              cands.push({ entityId: o.userData.entityId, kind, point: h.point, distance: h.distance })
            }
          }
        }
        if (cands.length) {
          cands.sort((a, b) => a.distance - b.distance)
          const nearest = cands[0]
          // draggable things (saunas, props) win near-ties against flat
          // fills/lines lying just behind them
          const graspable = cands.find(
            (c) => (c.kind === 'mesh' || c.kind === 'prop') && c.distance <= nearest.distance + 1.5,
          )
          const chosen = graspable ?? nearest
          return { entityId: chosen.entityId, kind: chosen.kind, point: chosen.point }
        }
        // underlay only when nothing else is under the cursor
        for (const h of raycaster.intersectObjects(env.underlayGroup.children, true)) {
          let o: THREE.Object3D | null = h.object
          while (o && !o.userData.entityId) o = o.parent
          if (o?.userData.entityId) return { entityId: o.userData.entityId, kind: 'underlay', point: h.point }
        }
        return null
      },
      preview: env.previewGroup,
      clearPreview: () => {
        const g = env.previewGroup
        while (g.children.length) {
          const c = g.children[0]
          g.remove(c)
          c.traverse((o) => {
            if (o instanceof THREE.Mesh) {
              o.geometry.dispose()
              ;(o.material as THREE.Material).dispose?.()
            }
          })
        }
      },
      openDimInput: (req) => eph().set({ dimInput: req }),
      closeDimInput: () => eph().set({ dimInput: null }),
    }

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return // left button only; middle/right belong to camera
      if (eph().dimInput) return // dim input open: clicks belong to it / cancel via Esc
      this.active?.onPointerDown?.(e, this.ctx)
    })
    canvas.addEventListener('pointermove', (e) => this.active?.onPointerMove?.(e, this.ctx))
    canvas.addEventListener('pointerup', (e) => {
      if (e.button !== 0) return
      this.active?.onPointerUp?.(e, this.ctx)
    })
    canvas.addEventListener('dblclick', (e) => {
      this.active?.onDoubleClick?.(e as unknown as PointerEvent, this.ctx)
    })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  }

  register(tool: Tool) {
    this.tools.set(tool.id, tool)
  }

  activate(id: ToolId) {
    if (this.active?.id === id) return
    this.active?.onExit?.(this.ctx)
    this.ctx.clearPreview()
    this.active = this.tools.get(id) ?? null
    this.active?.onEnter?.(this.ctx)
    useEphemeral.getState().set({ tool: id, hint: this.active?.hint ?? '', liveDim: null, snap: null, dimInput: null })
  }

  /** route a keydown; returns true if consumed */
  handleKey(e: KeyboardEvent): boolean {
    if (this.active?.onKey?.(e, this.ctx)) return true
    if (e.key === 'Escape') {
      // escalation step 2: back to select; step 3: clear selection
      if (this.active && this.active.id !== 'select') {
        this.activate('select')
        return true
      }
      if (eph().selection) {
        eph().set({ selection: null })
        return true
      }
    }
    return false
  }
}
