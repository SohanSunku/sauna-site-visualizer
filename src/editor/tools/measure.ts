import type { Pt2 } from '../../core/doc/schema'
import { formatFtIn } from '../../core/doc/units'
import { eph } from '../ephemeral'
import { calibrateLine } from '../lineMaterials'
import { PreviewLine } from './previewLines'
import type { Tool, ToolCtx } from './ToolManager'

/**
 * Measure (M): click two points, the distance stays on screen until the next
 * measurement, Esc, or leaving the tool. Snaps like everything else.
 */
export function makeMeasureTool(): Tool {
  let a: Pt2 | null = null
  let done = false
  let preview: PreviewLine | null = null

  const reset = (ctx: ToolCtx) => {
    a = null
    done = false
    preview?.clear()
    preview = null
    ctx.clearPreview()
    eph().set({ liveDim: null, snap: null })
  }

  return {
    id: 'measure',
    hint: 'Click two points to measure · snaps to endpoints and edges',

    onExit(ctx) {
      reset(ctx)
    },

    onPointerDown(e, ctx) {
      const snap = ctx.snap(e, { anchor: a ?? undefined })
      if (!snap) return
      if (!a || done) {
        reset(ctx)
        a = snap.point
        return
      }
      // second click: freeze the readout
      done = true
      if (!preview) preview = new PreviewLine(ctx.preview, calibrateLine)
      preview.set([a, snap.point])
      eph().set({
        liveDim: {
          text: formatFtIn(Math.hypot(snap.point.x - a.x, snap.point.y - a.y)),
          clientX: e.clientX,
          clientY: e.clientY,
        },
      })
    },

    onPointerMove(e, ctx) {
      if (done) return
      const snap = ctx.snap(e, { anchor: a ?? undefined })
      if (!snap || !a) return
      if (!preview) preview = new PreviewLine(ctx.preview, calibrateLine)
      preview.set([a, snap.point])
      eph().set({
        liveDim: {
          text: formatFtIn(Math.hypot(snap.point.x - a.x, snap.point.y - a.y)),
          clientX: e.clientX,
          clientY: e.clientY,
        },
      })
    },

    onKey(e, ctx) {
      if (e.key === 'Escape' && (a || done)) {
        reset(ctx)
        return true
      }
      return false
    },
  }
}
