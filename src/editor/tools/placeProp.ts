import { docActions } from '../store'
import { eph } from '../ephemeral'
import { mulberry32 } from '../../core/props/generators'
import type { Tool } from './ToolManager'

/**
 * Place-prop: activated from the props strip with a catalog id in ephemeral.
 * Each click drops an instance with a fresh seed and slight scale/rotation
 * jitter; keep clicking to scatter, Esc returns to select.
 */
export function makePlacePropTool(): Tool {
  let counter = Math.floor(Math.random() * 1e6)

  return {
    id: 'place-prop',
    hint: 'Click to place · keep clicking to scatter · Esc when done',

    onPointerDown(e, ctx) {
      const catalogId = eph().placeCatalogId
      if (!catalogId) return
      const snap = ctx.snap(e)
      if (!snap) return
      const seed = counter++
      const rnd = mulberry32(seed)
      const id = docActions().addProp({
        catalogId,
        seed,
        transform: {
          x: snap.point.x,
          y: snap.point.y,
          rotation: rnd() * Math.PI * 2,
          scale: 0.85 + rnd() * 0.3,
        },
      })
      eph().set({ selection: { kind: 'prop', id } })
    },
  }
}
