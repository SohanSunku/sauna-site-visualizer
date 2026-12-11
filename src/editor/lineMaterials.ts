import { LineMaterial } from 'three/addons/lines/LineMaterial.js'

/**
 * Shared fat-line materials for sketch entities. LineMaterial needs the
 * viewport resolution — update all of them on every resize.
 */

export const sketchLine = new LineMaterial({ color: 0x1c4587, linewidth: 2 })
export const selectedLine = new LineMaterial({ color: 0xd97742, linewidth: 3 })
export const previewLine = new LineMaterial({ color: 0x1c4587, linewidth: 2, dashed: false, transparent: true, opacity: 0.7 })
export const calibrateLine = new LineMaterial({ color: 0xcc3344, linewidth: 3 })

const all = [sketchLine, selectedLine, previewLine, calibrateLine]

export function setLineResolution(w: number, h: number) {
  for (const m of all) m.resolution.set(w, h)
}
