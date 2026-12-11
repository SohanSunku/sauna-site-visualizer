import type { Pt2 } from '../../core/doc/schema'
import { formatFtIn } from '../../core/doc/units'
import { docActions } from '../store'
import { eph } from '../ephemeral'
import { previewLine } from '../lineMaterials'
import { PreviewLine } from './previewLines'
import type { Tool, ToolCtx } from './ToolManager'

const CLOSE_RADIUS_PX = 12

/**
 * Line/polyline (L): click to place vertices, click the first vertex to close
 * into a region, Enter or double-click ends an open polyline, Esc pops the
 * last segment then cancels. Typing digits opens length/angle input.
 */
export function makeLineTool(): Tool {
  let verts: Pt2[] = []
  let preview: PreviewLine | null = null
  let cursor: Pt2 | null = null

  const reset = (ctx: ToolCtx) => {
    verts = []
    cursor = null
    preview?.clear()
    preview = null
    ctx.clearPreview()
    eph().set({ liveDim: null, snap: null })
  }

  const commit = (ctx: ToolCtx, closed: boolean) => {
    if (verts.length >= (closed ? 3 : 2)) {
      const id = docActions().addSketchEntity({
        verts: verts.map((v) => ({ x: v.x, y: v.y, bulge: 0 })),
        closed,
      })
      eph().set({ selection: { kind: 'sketch', id } })
    }
    reset(ctx)
  }

  const updatePreview = (ctx: ToolCtx) => {
    if (!preview) preview = new PreviewLine(ctx.preview, previewLine)
    preview.set(cursor && verts.length ? [...verts, cursor] : verts)
  }

  const addVertex = (p: Pt2, ctx: ToolCtx) => {
    verts.push(p)
    updatePreview(ctx)
  }

  return {
    id: 'line',
    hint: 'Click vertices · click first vertex to close · Enter ends · Shift = ortho · type digits for exact length',

    onExit(ctx) {
      reset(ctx)
    },

    onPointerDown(e, ctx) {
      const anchor = verts.at(-1)
      const snap = ctx.snap(e, { anchor })
      if (!snap) return
      // close the loop when clicking near the first vertex
      if (verts.length >= 3) {
        const first = ctx.toScreen(verts[0])
        if (Math.hypot(first.x - e.clientX, first.y - e.clientY) < CLOSE_RADIUS_PX) {
          commit(ctx, true)
          return
        }
      }
      addVertex(snap.point, ctx)
    },

    onPointerMove(e, ctx) {
      const anchor = verts.at(-1)
      const snap = ctx.snap(e, { anchor })
      if (!snap) return
      cursor = snap.point
      updatePreview(ctx)
      if (anchor) {
        const len = Math.hypot(cursor.x - anchor.x, cursor.y - anchor.y)
        const ang = (Math.atan2(cursor.y - anchor.y, cursor.x - anchor.x) * 180) / Math.PI
        eph().set({
          liveDim: {
            text: `${formatFtIn(len)} · ${((ang + 360) % 360).toFixed(0)}°`,
            clientX: e.clientX,
            clientY: e.clientY,
          },
        })
      }
    },

    onDoubleClick(_e, ctx) {
      // double-click fires after two pointerdowns added duplicate verts; drop one
      if (verts.length >= 2) {
        const a = verts.at(-1)!
        const b = verts.at(-2)!
        if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) verts.pop()
      }
      commit(ctx, false)
    },

    onKey(e, ctx) {
      if (e.key === 'Enter') {
        commit(ctx, false)
        return true
      }
      if (e.key === 'Escape') {
        if (verts.length > 1) {
          verts.pop()
          updatePreview(ctx)
          return true
        }
        if (verts.length === 1) {
          reset(ctx)
          return true
        }
        return false // escalate: leave tool
      }
      // typed exact dimension for the next segment
      if (/^[\d.]$/.test(e.key) && verts.length > 0 && cursor) {
        const anchor = verts.at(-1)!
        const angDefault = (Math.atan2(cursor.y - anchor.y, cursor.x - anchor.x) * 180) / Math.PI
        ctx.openDimInput({
          clientX: eph().liveDim?.clientX ?? 200,
          clientY: eph().liveDim?.clientY ?? 200,
          fields: [
            { key: 'len', label: 'Length', value: e.key, parse: 'ftin' },
            { key: 'ang', label: 'Angle°', value: angDefault.toFixed(0), parse: 'deg' },
          ],
          onCommit: (v) => {
            const len = v.len
            const ang = (v.ang * Math.PI) / 180
            if (len > 0) {
              addVertex({ x: anchor.x + Math.cos(ang) * len, y: anchor.y + Math.sin(ang) * len }, ctx)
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
