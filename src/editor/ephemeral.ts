import { create } from 'zustand'
import type { Pt2 } from '../core/doc/schema'
import type { ViewMode } from '../core/scene/cameraRig'
import type { SnapKind } from './snap/engine'

/** Non-undoable editor state: tools, selection, dialogs, live readouts. */

export type ToolId = 'select' | 'line' | 'rect' | 'arc' | 'measure' | 'calibrate' | 'place-prop'

export type Selection =
  | { kind: 'sketch'; id: string }
  | { kind: 'body'; id: string }
  | { kind: 'mesh'; id: string }
  | { kind: 'underlay'; id: string }
  | { kind: 'prop'; id: string }
  | null

/** modal dialog requests raised by import flows */
export type PendingDialog =
  | { kind: 'rectify'; file: Blob; objectUrl: string }
  | {
      kind: 'stl-units'
      format: 'stl' | 'glb'
      name: string
      buffer: ArrayBuffer
      sizeRaw: { x: number; y: number; z: number }
      triangles: number
      guessedUnit: string
      /** CAD STLs default Z-up; GLB is Y-up by spec */
      zUpDefault: boolean
    }
  | null

export interface DimField {
  key: string
  label: string
  /** initial text shown in the field */
  value: string
  /** how to parse the committed text */
  parse: 'ftin' | 'deg'
}

export interface DimInputRequest {
  clientX: number
  clientY: number
  fields: DimField[]
  onCommit: (values: Record<string, number>) => void
}

interface Ephemeral {
  mode: ViewMode
  tool: ToolId
  selection: Selection
  /** live dimension readout near the cursor while drawing */
  liveDim: { text: string; clientX: number; clientY: number } | null
  /** snap indicator marker (client coords) */
  snap: { clientX: number; clientY: number; kind: SnapKind } | null
  /** inline typed-dimension popover */
  dimInput: DimInputRequest | null
  /** calibration in progress: points picked so far */
  calibratePts: Pt2[]
  /** calibration awaiting distance input at these client coords */
  calibrateInput: { clientX: number; clientY: number } | null
  dialog: PendingDialog
  hint: string
  /** catalog id armed for the place-prop tool */
  placeCatalogId: string | null
  /** fullscreen presentation mode */
  present: boolean

  set: (partial: Partial<Ephemeral>) => void
}

export const useEphemeral = create<Ephemeral>()((set) => ({
  mode: 'sketch',
  tool: 'select',
  selection: null,
  liveDim: null,
  snap: null,
  dimInput: null,
  calibratePts: [],
  calibrateInput: null,
  dialog: null,
  hint: '',
  placeCatalogId: null,
  present: false,
  set: (partial) => set(partial),
}))

export const eph = () => useEphemeral.getState()
