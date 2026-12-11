import { useDoc, docActions } from '../store'
import { useEphemeral, eph } from '../ephemeral'
import { palette } from '../../core/scene/palette'
import { formatFtIn, parseFtIn } from '../../core/doc/units'
import type { Body, RoofType } from '../../core/doc/schema'
import { tessellate } from '../../core/geometry/polyline'
import { UNIT_TO_FEET, type SourceUnit } from '../../core/assets/stl'
import { deleteSelection } from '../tools/select'
import { getEditor } from '../editor'

/** Right-hand properties panel for the current selection. */
export function Properties() {
  const selection = useEphemeral((s) => s.selection)
  const doc = useDoc((s) => s.doc)
  if (!selection) return null

  if (selection.kind === 'sketch') {
    const entity = doc.sketch.find((e) => e.id === selection.id)
    if (!entity) return null
    const body = doc.bodies.find(
      (b) => ('regionId' in b && b.regionId === entity.id) || (b.kind === 'path' && b.entityId === entity.id),
    )
    if (body) return <BodyPanel bodyId={body.id} />
    if (!entity.closed) {
      return (
        <div className="panel">
          <h3>Polyline</h3>
          <div className="make-row">
            <button onClick={() => makeBody('path', entity.id)}>Make path</button>
          </div>
        </div>
      )
    }
    return (
      <div className="panel">
        <h3>Region</h3>
        <div className="make-row">
          {(['house', 'deck', 'terrain'] as const).map((kind) => (
            <button key={kind} onClick={() => makeBody(kind, entity.id)}>
              Make {kind}
            </button>
          ))}
        </div>
      </div>
    )
  }

  if (selection.kind === 'body') return <BodyPanel bodyId={selection.id} />
  if (selection.kind === 'mesh') return <MeshPanel meshId={selection.id} />
  if (selection.kind === 'prop') return <PropPanel propId={selection.id} />
  if (selection.kind === 'underlay') return <UnderlayPanel underlayId={selection.id} />
  return null
}

function PropPanel({ propId }: { propId: string }) {
  const prop = useDoc((s) => s.doc.props.find((p) => p.id === propId))
  if (!prop) return null
  const a = docActions()
  return (
    <div className="panel">
      <h3>{prop.catalogId}</h3>
      <div className="row">
        <label>Rotation</label>
        <input
          type="number"
          step={15}
          value={Math.round((prop.transform.rotation * 180) / Math.PI) % 360}
          onChange={(e) =>
            a.updateProp(propId, (p) => (p.transform.rotation = (Number(e.target.value) * Math.PI) / 180))
          }
        />
      </div>
      <div className="row">
        <label>Scale</label>
        <input
          type="range"
          min={0.4}
          max={2.5}
          step={0.05}
          value={prop.transform.scale}
          onChange={(e) => a.updateProp(propId, (p) => (p.transform.scale = Number(e.target.value)))}
        />
      </div>
      <div className="row">
        <label>Variant</label>
        <button onClick={() => a.updateProp(propId, (p) => p.seed++)}>Shuffle</button>
      </div>
      <div className="row">
        <label>Snap to surface</label>
        <input
          type="checkbox"
          checked={prop.snap !== false}
          onChange={(e) => a.updateProp(propId, (p) => (p.snap = e.target.checked))}
        />
      </div>
      <div className="row">
        <button onClick={() => deleteSelection(getEditor().tools.ctx)}>Delete</button>
      </div>
    </div>
  )
}

function makeBody(kind: 'house' | 'deck' | 'terrain' | 'path', regionId: string) {
  const a = docActions()
  let id: string
  if (kind === 'house') {
    id = a.addBody({
      kind: 'house',
      regionId,
      wallHeightFt: 9,
      wallColor: palette.sageSiding,
      roof: { type: 'gable', pitch: 6, overhangFt: 1.5, ridgeAxis: 'long', color: palette.roofBrown },
    })
  } else if (kind === 'deck') {
    id = a.addBody({ kind: 'deck', regionId, heightFt: 1.5, plankDirDeg: 0, posts: true, skirt: true })
  } else if (kind === 'path') {
    id = a.addBody({ kind: 'path', entityId: regionId, widthFt: 3, surface: 'gravel' })
  } else {
    id = a.addBody({ kind: 'terrain', regionId, surface: 'grass' })
  }
  eph().set({ selection: { kind: 'body', id } })
}

function BodyPanel({ bodyId }: { bodyId: string }) {
  const body = useDoc((s) => s.doc.bodies.find((b) => b.id === bodyId))
  if (!body) return null
  const a = docActions()

  return (
    <div className="panel">
      <h3>{body.kind}</h3>

      {body.kind === 'house' && (
        <>
          <FtRow
            label="Wall height"
            value={body.wallHeightFt}
            onChange={(v) => a.updateBody(bodyId, (b) => b.kind === 'house' && (b.wallHeightFt = v))}
          />
          <FtRow
            label="Floor level"
            value={body.baseElevationFt ?? 0}
            onChange={(v) => a.updateBody(bodyId, (b) => b.kind === 'house' && (b.baseElevationFt = v))}
          />
          <div className="row">
            <label>Cladding</label>
            <select
              value={body.cladding ?? 'stucco'}
              onChange={(e) =>
                a.updateBody(
                  bodyId,
                  (b) => b.kind === 'house' && (b.cladding = e.target.value as 'stucco' | 'batten'),
                )
              }
            >
              <option value="stucco">stucco</option>
              <option value="batten">wood battens</option>
            </select>
          </div>
          <div className="row">
            <label>Roof</label>
            <select
              value={body.roof.type}
              onChange={(e) =>
                a.updateBody(bodyId, (b) => b.kind === 'house' && (b.roof.type = e.target.value as RoofType))
              }
            >
              <option value="gable">gable</option>
              <option value="hip">hip</option>
              <option value="shed">shed</option>
              <option value="flat">flat</option>
              <option value="none">none (walls only)</option>
            </select>
          </div>
          <div className="row">
            <label>Pitch (rise/12)</label>
            <input
              type="number"
              min={0}
              max={12}
              step={0.5}
              value={body.roof.pitch}
              onChange={(e) =>
                a.updateBody(bodyId, (b) => b.kind === 'house' && (b.roof.pitch = Number(e.target.value)))
              }
            />
          </div>
          <div className="row">
            <label>Ridge axis</label>
            <select
              value={body.roof.ridgeAxis}
              onChange={(e) =>
                a.updateBody(
                  bodyId,
                  (b) => b.kind === 'house' && (b.roof.ridgeAxis = e.target.value as 'long' | 'short'),
                )
              }
            >
              <option value="long">long</option>
              <option value="short">short</option>
            </select>
          </div>
          <FtRow
            label="Overhang"
            value={body.roof.overhangFt}
            onChange={(v) => a.updateBody(bodyId, (b) => b.kind === 'house' && (b.roof.overhangFt = v))}
          />
          <ColorRow
            label="Walls"
            value={body.wallColor}
            onChange={(v) => a.updateBody(bodyId, (b) => b.kind === 'house' && (b.wallColor = v))}
          />
          <ColorRow
            label="Roof"
            value={body.roof.color}
            onChange={(v) => a.updateBody(bodyId, (b) => b.kind === 'house' && (b.roof.color = v))}
          />
          <ColorRow
            label="Soffit"
            value={body.roof.soffitColor ?? body.roof.color}
            onChange={(v) => a.updateBody(bodyId, (b) => b.kind === 'house' && (b.roof.soffitColor = v))}
          />
          <ColorRow
            label="Frames"
            value={body.frameColor ?? palette.frameDark}
            onChange={(v) => a.updateBody(bodyId, (b) => b.kind === 'house' && (b.frameColor = v))}
          />
          <WallEdges body={body} />
          <Windows body={body} />
        </>
      )}

      {body.kind === 'deck' && (
        <>
          <FtRow
            label="Deck height"
            value={body.heightFt}
            onChange={(v) => a.updateBody(bodyId, (b) => b.kind === 'deck' && (b.heightFt = v))}
          />
          <div className="row">
            <label>Plank dir°</label>
            <input
              type="number"
              step={15}
              value={body.plankDirDeg}
              onChange={(e) =>
                a.updateBody(bodyId, (b) => b.kind === 'deck' && (b.plankDirDeg = Number(e.target.value)))
              }
            />
          </div>
          <div className="row">
            <label>Posts</label>
            <input
              type="checkbox"
              checked={body.posts}
              onChange={(e) => a.updateBody(bodyId, (b) => b.kind === 'deck' && (b.posts = e.target.checked))}
            />
          </div>
          <div className="row">
            <label>Skirt</label>
            <input
              type="checkbox"
              checked={body.skirt}
              onChange={(e) => a.updateBody(bodyId, (b) => b.kind === 'deck' && (b.skirt = e.target.checked))}
            />
          </div>
          <div className="row">
            <label>Railings</label>
            <input
              type="checkbox"
              checked={!!body.railEdges?.length}
              onChange={(e) =>
                a.updateBody(bodyId, (b) => {
                  if (b.kind !== 'deck') return
                  // all perimeter edges or none; per-edge picking comes later
                  b.railEdges = e.target.checked ? Array.from({ length: 32 }, (_, i) => i) : []
                })
              }
            />
          </div>
        </>
      )}

      {body.kind === 'path' && (
        <>
          <FtRow
            label="Width"
            value={body.widthFt}
            onChange={(v) => a.updateBody(bodyId, (b) => b.kind === 'path' && (b.widthFt = v))}
          />
          <div className="row">
            <label>Surface</label>
            <select
              value={body.surface}
              onChange={(e) =>
                a.updateBody(
                  bodyId,
                  (b) => b.kind === 'path' && (b.surface = e.target.value as 'gravel' | 'stone' | 'dirt'),
                )
              }
            >
              <option value="gravel">gravel</option>
              <option value="stone">stone</option>
              <option value="dirt">dirt</option>
            </select>
          </div>
        </>
      )}

      {body.kind === 'terrain' && (
        <>
        <FtRow
          label="Level"
          value={body.baseElevationFt ?? 0}
          onChange={(v) => a.updateBody(bodyId, (b) => b.kind === 'terrain' && (b.baseElevationFt = v))}
        />
        <div className="row">
          <label>Surface</label>
          <select
            value={body.surface}
            onChange={(e) =>
              a.updateBody(
                bodyId,
                (b) => b.kind === 'terrain' && (b.surface = e.target.value as typeof body.surface),
              )
            }
          >
            <option value="grass">grass</option>
            <option value="dirt">dirt</option>
            <option value="gravel">gravel</option>
            <option value="stone">stone</option>
            <option value="water">water</option>
          </select>
        </div>
        </>
      )}

      <div className="row">
        <button onClick={() => deleteSelection(getEditor().tools.ctx)}>Delete</button>
      </div>
    </div>
  )
}

const DEFAULT_WINDOWS = { sillFt: 2.5, headFt: 8.5, widthFt: 5, spacingFt: 3 }

/** punched openings on every solid wall of the volume */
function Windows({ body }: { body: Extract<Body, { kind: 'house' }> }) {
  const a = docActions()
  const w = body.windows
  const set = (fn: (win: NonNullable<typeof body.windows>) => void) =>
    a.updateBody(body.id, (b) => {
      if (b.kind === 'house' && b.windows) fn(b.windows)
    })
  return (
    <>
      <div className="row">
        <label>Windows</label>
        <input
          type="checkbox"
          checked={!!w}
          onChange={(e) =>
            a.updateBody(body.id, (b) => {
              if (b.kind !== 'house') return
              b.windows = e.target.checked ? { ...DEFAULT_WINDOWS } : undefined
            })
          }
        />
      </div>
      {w && (
        <>
          <FtRow label="Sill" value={w.sillFt} onChange={(v) => set((win) => (win.sillFt = v))} />
          <FtRow label="Head" value={w.headFt} onChange={(v) => set((win) => (win.headFt = v))} />
          <FtRow label="Opening w." value={w.widthFt} onChange={(v) => set((win) => (win.widthFt = v))} />
          <FtRow label="Pier w." value={w.spacingFt} onChange={(v) => set((win) => (win.spacingFt = v))} />
        </>
      )}
    </>
  )
}

const EDGE_LABEL = { solid: '▮', glass: '▨', open: '▯' } as const
const EDGE_NEXT = { solid: 'glass', glass: 'open', open: 'solid' } as const

/**
 * One chip per perimeter edge, cycling solid → glass → open. Edge indices match
 * the tessellated region ring, which is what the builder walks.
 */
function WallEdges({ body }: { body: Extract<Body, { kind: 'house' }> }) {
  const region = useDoc((s) => s.doc.sketch.find((e) => e.id === body.regionId))
  if (!region) return null
  const count = Math.min(tessellate(region).length, 16)
  const kindOf = (i: number): 'solid' | 'glass' | 'open' =>
    body.glassEdges?.includes(i) ? 'glass' : body.openEdges?.includes(i) ? 'open' : 'solid'

  return (
    <>
      <div className="row">
        <label title="Cycle each wall: solid, glass, open">Walls (per edge)</label>
      </div>
      <div className="chips">
        {Array.from({ length: count }, (_, i) => {
          const kind = kindOf(i)
          return (
            <button
              key={i}
              className={kind !== 'solid' ? 'active' : ''}
              title={`Edge ${i + 1}: ${kind}`}
              onClick={() =>
                docActions().updateBody(body.id, (b) => {
                  if (b.kind !== 'house') return
                  const next = EDGE_NEXT[kind]
                  b.glassEdges = (b.glassEdges ?? []).filter((e) => e !== i)
                  b.openEdges = (b.openEdges ?? []).filter((e) => e !== i)
                  if (next === 'glass') b.glassEdges.push(i)
                  if (next === 'open') b.openEdges.push(i)
                })
              }
            >
              {i + 1}
              {EDGE_LABEL[kind]}
            </button>
          )
        })}
      </div>
    </>
  )
}

function MeshPanel({ meshId }: { meshId: string }) {
  const mesh = useDoc((s) => s.doc.meshes.find((m) => m.id === meshId))
  if (!mesh) return null
  const a = docActions()
  return (
    <div className="panel">
      <h3>{mesh.name}</h3>
      <div className="row">
        <label>Rotation</label>
        <input
          type="number"
          step={15}
          value={Math.round((mesh.transform.rotation * 180) / Math.PI)}
          onChange={(e) =>
            a.updateMesh(meshId, (m) => (m.transform.rotation = (Number(e.target.value) * Math.PI) / 180))
          }
        />
      </div>
      <div className="row">
        <label>Style</label>
        <select
          value={mesh.styleMode}
          onChange={(e) => a.updateMesh(meshId, (m) => (m.styleMode = e.target.value as 'styled' | 'original'))}
        >
          <option value="styled">cedar (styled)</option>
          <option value="original">{mesh.format === 'glb' ? 'original colors' : 'original'}</option>
        </select>
      </div>
      <div className="row">
        <label>Source units</label>
        <select
          value={closestUnit(mesh.unitScale)}
          onChange={(e) =>
            a.updateMesh(meshId, (m) => (m.unitScale = UNIT_TO_FEET[e.target.value as SourceUnit]))
          }
        >
          {(Object.keys(UNIT_TO_FEET) as SourceUnit[]).map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </div>
      <div className="row">
        <label>Reflect</label>
        <input
          type="checkbox"
          checked={!!mesh.mirrored}
          onChange={(e) => a.updateMesh(meshId, (m) => (m.mirrored = e.target.checked))}
        />
      </div>
      <FtRow
        label="Raise"
        value={mesh.elevationFt ?? 0}
        onChange={(v) => a.updateMesh(meshId, (m) => (m.elevationFt = v))}
      />
      <div className="row">
        <label>Snap to surface</label>
        <input
          type="checkbox"
          checked={mesh.snap !== false}
          onChange={(e) => a.updateMesh(meshId, (m) => (m.snap = e.target.checked))}
        />
      </div>
      <div className="row">
        <button onClick={() => deleteSelection(getEditor().tools.ctx)}>Delete</button>
      </div>
    </div>
  )
}

function UnderlayPanel({ underlayId }: { underlayId: string }) {
  const u = useDoc((s) => s.doc.underlays.find((x) => x.id === underlayId))
  if (!u) return null
  const a = docActions()
  return (
    <div className="panel">
      <h3>Plan underlay</h3>
      <div className="row">
        <label>Opacity</label>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={u.opacity}
          onChange={(e) => a.updateUnderlay(underlayId, (ul) => (ul.opacity = Number(e.target.value)))}
        />
      </div>
      <div className="row">
        <label>Grayscale</label>
        <input
          type="checkbox"
          checked={u.grayscale}
          onChange={(e) => a.updateUnderlay(underlayId, (ul) => (ul.grayscale = e.target.checked))}
        />
      </div>
      <div className="row">
        <label>Width: {formatFtIn(u.widthFt)}</label>
        <button onClick={() => getEditor().activate('calibrate')}>Recalibrate</button>
      </div>
      <div className="row">
        <button onClick={() => deleteSelection(getEditor().tools.ctx)}>Delete</button>
      </div>
    </div>
  )
}

function closestUnit(unitScale: number): SourceUnit {
  let best: SourceUnit = 'mm'
  let bestDiff = Infinity
  for (const [u, s] of Object.entries(UNIT_TO_FEET) as [SourceUnit, number][]) {
    const d = Math.abs(s - unitScale)
    if (d < bestDiff) {
      bestDiff = d
      best = u
    }
  }
  return best
}

/** labeled swatch — commits live while dragging the picker */
function ColorRow({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="row">
      <label>{label}</label>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

/** labeled ft-in text input that commits on Enter/blur */
function FtRow({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="row">
      <label>{label}</label>
      <input
        type="text"
        key={value} // reset the field when the doc value changes
        defaultValue={formatFtIn(value)}
        onBlur={(e) => {
          const v = parseFtIn(e.target.value)
          if (v !== null && v !== value) onChange(v)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        }}
      />
    </div>
  )
}
