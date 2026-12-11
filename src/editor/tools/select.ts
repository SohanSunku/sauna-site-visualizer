import type { Pt2, ProjectDoc } from '../../core/doc/schema'
import { docActions, useDoc, withGesture } from '../store'
import { eph } from '../ephemeral'
import type { Tool, ToolCtx } from './ToolManager'

/**
 * Select: click picks an entity; dragging moves it on the ground plane —
 * meshes directly, sketch entities by translating verts, bodies via their
 * region. R rotates a selected mesh 45°, Delete removes.
 */

type DragTarget =
  | { kind: 'mesh'; id: string }
  | { kind: 'prop'; id: string }
  | { kind: 'sketch'; id: string; origVerts: { x: number; y: number; bulge: number }[] }

export function makeSelectTool(): Tool {
  let drag: { target: DragTarget; start: Pt2 } | null = null
  let moved = false
  /** doc snapshot at drag start, so the whole drag lands as one undo step */
  let preDragDoc: ProjectDoc | null = null

  const endDrag = () => {
    drag = null
    moved = false
    preDragDoc = null
  }

  return {
    id: 'select',
    hint: 'Click to select · drag to move · R rotates a sauna 45° · Del deletes',

    onPointerDown(e, ctx) {
      const hit = ctx.pick(e)
      if (!hit) {
        eph().set({ selection: null })
        return
      }
      if (hit.kind === 'underlay') {
        // underlay is background: selectable for its panel, never draggable
        eph().set({ selection: { kind: 'underlay', id: hit.entityId } })
        return
      }
      eph().set({ selection: { kind: hit.kind, id: hit.entityId } })

      const g = ctx.groundPoint(e)
      if (!g) return
      const doc = useDoc.getState().doc

      let target: DragTarget | null = null
      if (hit.kind === 'mesh' || hit.kind === 'prop') {
        target = { kind: hit.kind, id: hit.entityId }
      } else {
        // body drags its region; sketch drags itself
        const regionId =
          hit.kind === 'body'
            ? (() => {
                const b = doc.bodies.find((x) => x.id === hit.entityId)
                return b ? ('regionId' in b ? b.regionId : b.entityId) : null
              })()
            : hit.entityId
        const entity = regionId ? doc.sketch.find((s) => s.id === regionId) : null
        if (entity) {
          target = { kind: 'sketch', id: entity.id, origVerts: entity.verts.map((v) => ({ ...v })) }
        }
      }
      if (!target) return

      drag = { target, start: g }
      preDragDoc = doc
      useDoc.temporal.getState().pause()
      ctx.env.canvas.setPointerCapture(e.pointerId)
    },

    onPointerMove(e, ctx) {
      if (!drag) return
      const g = ctx.groundPoint(e)
      if (!g) return
      moved = true
      let dx = g.x - drag.start.x
      let dy = g.y - drag.start.y
      // grid-quantize the delta so moved geometry stays on grid
      const gs = 0.25
      dx = Math.round(dx / gs) * gs
      dy = Math.round(dy / gs) * gs

      const t = drag.target
      if (t.kind === 'mesh') {
        const orig = preDragDoc!.meshes.find((m) => m.id === t.id)
        if (!orig) return
        docActions().updateMesh(t.id, (m) => {
          m.transform.x = orig.transform.x + dx
          m.transform.y = orig.transform.y + dy
        })
      } else if (t.kind === 'prop') {
        const orig = preDragDoc!.props.find((p) => p.id === t.id)
        if (!orig) return
        docActions().updateProp(t.id, (p) => {
          p.transform.x = orig.transform.x + dx
          p.transform.y = orig.transform.y + dy
        })
      } else {
        docActions().updateSketchEntity(t.id, (s) => {
          s.verts = t.origVerts.map((v) => ({ x: v.x + dx, y: v.y + dy, bulge: v.bulge }))
        })
      }
    },

    onPointerUp(e, ctx) {
      if (drag) {
        ctx.env.canvas.releasePointerCapture?.(e.pointerId)
        const temporal = useDoc.temporal.getState()
        if (moved && preDragDoc) {
          // one undo step for the whole drag: rewind to the pre-drag doc while
          // untracked, then re-apply the final doc as a single tracked change
          const finalDoc = useDoc.getState().doc
          useDoc.setState({ doc: preDragDoc })
          temporal.resume()
          useDoc.setState({ doc: finalDoc })
        } else {
          temporal.resume()
        }
      }
      endDrag()
    },

    onKey(e, ctx) {
      const sel = eph().selection
      if (!sel) return false
      if (e.key === 'Delete' || e.key === 'Backspace') {
        deleteSelection(ctx)
        return true
      }
      if ((e.key === 'r' || e.key === 'R') && sel.kind === 'mesh') {
        docActions().updateMesh(sel.id, (m) => {
          m.transform.rotation += Math.PI / 4
        })
        return true
      }
      if ((e.key === 'r' || e.key === 'R') && sel.kind === 'prop') {
        docActions().updateProp(sel.id, (p) => {
          p.transform.rotation += Math.PI / 4
        })
        return true
      }
      return false
    },
  }
}

export function deleteSelection(_ctx: ToolCtx) {
  const sel = eph().selection
  if (!sel) return
  const a = docActions()
  withGesture(() => {
    if (sel.kind === 'sketch') a.deleteSketchEntity(sel.id)
    else if (sel.kind === 'body') a.deleteBody(sel.id)
    else if (sel.kind === 'mesh') a.deleteMesh(sel.id)
    else if (sel.kind === 'prop') a.deleteProp(sel.id)
    else if (sel.kind === 'underlay') a.deleteUnderlay(sel.id)
  })
  eph().set({ selection: null })
}
