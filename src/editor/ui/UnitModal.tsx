import { useState } from 'react'
import { UNIT_TO_FEET, TRIANGLE_WARN_THRESHOLD, type SourceUnit } from '../../core/assets/stl'
import { formatFtIn } from '../../core/doc/units'
import { finishMeshImport } from '../imports'
import { eph } from '../ephemeral'

const UNITS: SourceUnit[] = ['mm', 'cm', 'in', 'ft', 'm']

/** Mesh files may carry no units — confirm scale (and up-axis) before placing. */
export function UnitModal(props: {
  format: 'stl' | 'glb'
  name: string
  buffer: ArrayBuffer
  sizeRaw: { x: number; y: number; z: number }
  triangles: number
  guessedUnit: string
  zUpDefault: boolean
}) {
  const [unit, setUnit] = useState<SourceUnit>(props.guessedUnit as SourceUnit)
  const [zUp, setZUp] = useState(props.zUpDefault)
  const [mirrored, setMirrored] = useState(false)
  const [busy, setBusy] = useState(false)

  const s = UNIT_TO_FEET[unit]
  const ft = {
    x: props.sizeRaw.x * s,
    y: props.sizeRaw.y * s,
    z: props.sizeRaw.z * s,
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h2>Import {props.name}</h2>
        <p className="sub">
          {props.format === 'glb'
            ? 'GLB with materials — colors come along. Confirm the source units.'
            : 'STL files carry no units — confirm the source units so the sauna lands at real size.'}
        </p>
        <div className="unit-choices">
          {UNITS.map((u) => (
            <button key={u} className={u === unit ? 'active' : ''} onClick={() => setUnit(u)}>
              {u}
            </button>
          ))}
        </div>
        <table className="unit-table">
          <tbody>
            <tr>
              <td>Footprint</td>
              <td className="val">
                {formatFtIn(ft.x)} × {formatFtIn(zUp ? ft.y : ft.z)}
              </td>
            </tr>
            <tr>
              <td>Height</td>
              <td className="val">{formatFtIn(zUp ? ft.z : ft.y)}</td>
            </tr>
            <tr>
              <td>Triangles</td>
              <td className="val">
                {props.triangles.toLocaleString()}
                {props.triangles > TRIANGLE_WARN_THRESHOLD
                  ? ' — heavy; ask the manufacturer for a lighter export'
                  : ''}
              </td>
            </tr>
          </tbody>
        </table>
        <div className="panel-like row" style={{ margin: '6px 0' }}>
          <label>
            <input type="checkbox" checked={zUp} onChange={(e) => setZUp(e.target.checked)} /> Z-up
            source {props.format === 'glb' ? '(GLB is usually Y-up)' : '(typical CAD export)'}
          </label>
        </div>
        <div className="panel-like row" style={{ margin: '6px 0' }}>
          <label>
            <input type="checkbox" checked={mirrored} onChange={(e) => setMirrored(e.target.checked)} />{' '}
            Reflect (mirror left ↔ right)
          </label>
        </div>
        <div className="actions">
          <button onClick={() => eph().set({ dialog: null })}>Cancel</button>
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await finishMeshImport(props.name, props.buffer, unit, zUp, props.format, mirrored)
            }}
          >
            {busy ? 'Importing…' : 'Place in scene'}
          </button>
        </div>
      </div>
    </div>
  )
}
