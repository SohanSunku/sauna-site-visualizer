import type { Pt2 } from '../../core/doc/schema'
import { formatFtIn } from '../../core/doc/units'
import { docActions } from '../store'
import { eph } from '../ephemeral'
import { previewLine } from '../lineMaterials'
import { PreviewLine } from './previewLines'
import type { Tool, ToolCtx } from './ToolManager'

/**
 * Rect (R): CAD-style two-click rectangle. First click anchors a corner, live
 * W x D readout follows the cursor, second click commits a closed region.
 * Typing digits after the first click opens exact W x D input.
 */
export function makeRectTool(): Tool {
  let anchor: Pt2 | null = null
  let cursor: Pt2 | null = null
  let preview: PreviewLine | null = null

  const clear = (ctx: ToolCtx) => {
    anchor = null
    cursor = null
    preview?.clear()
    preview = null
    ctx.clearPreview()
    eph().set({ liveDim: null, snap: null })
  }

  const commitRect = (a: Pt2, b: Pt2, ctx: ToolCtx) => {
    if (Math.abs(b.x - a.x) < 0.1 || Math.abs(b.y - a.y) < 0.1) return
    const id = docActions().addSketchEntity({
      verts: [
        { x: a.x, y: a.y, bulge: 0 },
        { x: b.x, y: a.y, bulge: 0 },
        { x: b.x, y: b.y, bulge: 0 },
        { x: a.x, y: b.y, bulge: 0 },
      ],
      closed: true,
    })
    clear(ctx)
    eph().set({ selection: { kind: 'sketch', id } })
  }

  return {
    id: 'rect',
    hint: 'Click first corner, then opposite corner · type digits for exact W × D · Esc cancels',

    onExit(ctx) {
      clear(ctx)
    },

    onPointerDown(e, ctx) {
      const snap = ctx.snap(e, { anchor: anchor ?? undefined })
      if (!snap) return
      if (!anchor) {
        anchor = snap.point
        return
      }
      commitRect(anchor, snap.point, ctx)
    },

    onPointerMove(e, ctx) {
      const snap = ctx.snap(e, { anchor: anchor ?? undefined })
      if (!snap) return
      cursor = snap.point
      if (!anchor) return
      const p = snap.point
      if (!preview) preview = new PreviewLine(ctx.preview, previewLine)
      preview.set([
        { x: anchor.x, y: anchor.y },
        { x: p.x, y: anchor.y },
        { x: p.x, y: p.y },
        { x: anchor.x, y: p.y },
        { x: anchor.x, y: anchor.y },
      ])
      eph().set({
        liveDim: {
          text: `${formatFtIn(Math.abs(p.x - anchor.x))} × ${formatFtIn(Math.abs(p.y - anchor.y))}`,
          clientX: e.clientX,
          clientY: e.clientY,
        },
      })
    },

    onKey(e, ctx) {
      if (e.key === 'Escape' && anchor) {
        clear(ctx) // cancel current rect but stay in the tool
        return true
      }
      if (/^[\d.]$/.test(e.key) && anchor) {
        const a = anchor
        // extend in the direction the cursor currently sits (default NE)
        const sx = cursor && cursor.x < a.x ? -1 : 1
        const sy = cursor && cursor.y < a.y ? -1 : 1
        ctx.openDimInput({
          clientX: eph().liveDim?.clientX ?? 200,
          clientY: eph().liveDim?.clientY ?? 200,
          fields: [
            { key: 'w', label: 'Width', value: e.key, parse: 'ftin' },
            { key: 'd', label: 'Depth', value: '', parse: 'ftin' },
          ],
          onCommit: (v) => {
            if (v.w > 0 && v.d > 0) {
              commitRect(a, { x: a.x + sx * v.w, y: a.y + sy * v.d }, ctx)
            }
            ctx.closeDimInput()
          },
        })
        return true
      }
      return false
    },
  }
}
