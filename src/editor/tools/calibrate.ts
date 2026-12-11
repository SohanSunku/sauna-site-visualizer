import { Line2 } from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import type { Pt2 } from '../../core/doc/schema'
import { formatFtIn } from '../../core/doc/units'
import { docActions, useDoc } from '../store'
import { eph } from '../ephemeral'
import { calibrateLine } from '../lineMaterials'
import type { Tool, ToolCtx } from './ToolManager'

/**
 * Calibrate: click two points of a known dimension on the underlay, then type
 * the real distance (ft-in) into the popover the UI raises. The underlay's
 * widthFt is rescaled about the segment midpoint so the clicked points stay put.
 */
export function makeCalibrateTool(): Tool {
  let pts: Pt2[] = []
  let ghost: Line2 | null = null

  const clear = (ctx: ToolCtx) => {
    pts = []
    ghost = null
    ctx.clearPreview()
    eph().set({ calibratePts: [], calibrateInput: null, liveDim: null })
  }

  return {
    id: 'calibrate',
    hint: 'Click both ends of a known dimension on the plan, then type its real length',

    onExit(ctx) {
      clear(ctx)
    },

    onPointerDown(e, ctx) {
      if (eph().calibrateInput) return // waiting on the distance input
      const p = ctx.groundPoint(e) // no grid snap — click the printed dim exactly
      if (!p) return
      pts.push(p)
      eph().set({ calibratePts: [...pts] })
      if (pts.length === 2) {
        eph().set({ calibrateInput: { clientX: e.clientX, clientY: e.clientY } })
      }
    },

    onPointerMove(e, ctx) {
      if (pts.length !== 1) return
      const p = ctx.groundPoint(e)
      if (!p) return
      if (!ghost) {
        const geo = new LineGeometry()
        geo.setPositions([0, 0, 0, 0, 0, 0])
        ghost = new Line2(geo, calibrateLine)
        ctx.preview.add(ghost)
      }
      const y = 0.07
      ghost.geometry.setPositions([pts[0].x, y, -pts[0].y, p.x, y, -p.y])
      ghost.computeLineDistances()
      eph().set({
        liveDim: {
          text: formatFtIn(Math.hypot(p.x - pts[0].x, p.y - pts[0].y)),
          clientX: e.clientX,
          clientY: e.clientY,
        },
      })
    },

    onKey(e, ctx) {
      if (e.key === 'Escape' && (pts.length > 0 || eph().calibrateInput)) {
        clear(ctx)
        return true
      }
      return false
    },
  }
}

/**
 * Called by the UI once the user typed the real distance. Rescales the (single)
 * underlay so the measured segment matches, keeping its midpoint fixed.
 */
export function applyCalibration(realDistFt: number) {
  const state = eph()
  const [a, b] = state.calibratePts
  if (!a || !b || realDistFt <= 0) return
  const measured = Math.hypot(b.x - a.x, b.y - a.y)
  if (measured < 1e-6) return
  const factor = realDistFt / measured
  const u = useDoc.getState().doc.underlays[0]
  if (!u) return
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  docActions().updateUnderlay(u.id, (ul) => {
    ul.widthFt *= factor
    // keep the clicked midpoint stationary while the image scales about its own center
    ul.transform.x = mid.x + (ul.transform.x - mid.x) * factor
    ul.transform.y = mid.y + (ul.transform.y - mid.y) * factor
    ul.calibration = { a, b, distFt: realDistFt }
  })
  state.set({ calibratePts: [], calibrateInput: null, liveDim: null })
}
