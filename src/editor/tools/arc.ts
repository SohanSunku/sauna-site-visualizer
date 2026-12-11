import type { Pt2 } from '../../core/doc/schema'
import { formatFtIn } from '../../core/doc/units'
import { bulgeFrom3Points, tessellate } from '../../core/geometry/polyline'
import { docActions } from '../store'
import { eph } from '../ephemeral'
import { previewLine } from '../lineMaterials'
import { PreviewLine } from './previewLines'
import type { Tool, ToolCtx } from './ToolManager'

/**
 * Arc (A): 3-point — click start, click end, then a point the arc passes
 * through. Stored as a 2-vertex bulge entity.
 */
export function makeArcTool(): Tool {
  let pts: Pt2[] = [] // [start, end]
  let preview: PreviewLine | null = null

  const reset = (ctx: ToolCtx) => {
    pts = []
    preview?.clear()
    preview = null
    ctx.clearPreview()
    eph().set({ liveDim: null, snap: null })
  }

  const previewArc = (through: Pt2, ctx: ToolCtx) => {
    if (!preview) preview = new PreviewLine(ctx.preview, previewLine)
    const [s, e] = pts
    const bulge = bulgeFrom3Points(s, e, through)
    const arcPts = tessellate({
      id: '_preview',
      rev: 0,
      verts: [
        { x: s.x, y: s.y, bulge },
        { x: e.x, y: e.y, bulge: 0 },
      ],
      closed: false,
    })
    preview.set(arcPts)
  }

  return {
    id: 'arc',
    hint: 'Click start · click end · click a point on the arc',

    onExit(ctx) {
      reset(ctx)
    },

    onPointerDown(e, ctx) {
      const snap = ctx.snap(e, { anchor: pts.at(-1) })
      if (!snap) return
      if (pts.length < 2) {
        pts.push(snap.point)
        return
      }
      // third click: commit
      const [s, en] = pts
      const bulge = bulgeFrom3Points(s, en, snap.point)
      const id = docActions().addSketchEntity({
        verts: [
          { x: s.x, y: s.y, bulge },
          { x: en.x, y: en.y, bulge: 0 },
        ],
        closed: false,
      })
      eph().set({ selection: { kind: 'sketch', id } })
      reset(ctx)
    },

    onPointerMove(e, ctx) {
      const snap = ctx.snap(e, { anchor: pts.at(-1) })
      if (!snap) return
      if (pts.length === 1) {
        if (!preview) preview = new PreviewLine(ctx.preview, previewLine)
        preview.set([pts[0], snap.point])
        eph().set({
          liveDim: {
            text: `chord ${formatFtIn(Math.hypot(snap.point.x - pts[0].x, snap.point.y - pts[0].y))}`,
            clientX: e.clientX,
            clientY: e.clientY,
          },
        })
      } else if (pts.length === 2) {
        previewArc(snap.point, ctx)
      }
    },

    onKey(e) {
      if (e.key === 'Escape' && pts.length > 0) {
        pts.pop()
        if (pts.length < 2) preview?.clear()
        return true
      }
      return false
    },
  }
}
