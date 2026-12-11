import { useEffect, useRef, useState } from 'react'
import { initEditor, getEditor } from '../editor'
import { useEphemeral, eph, type ToolId } from '../ephemeral'
import { undo, redo } from '../store'
import { parseFtIn } from '../../core/doc/units'
import { applyCalibration } from '../tools/calibrate'
import { handleFiles } from '../imports'
import { Properties } from './Properties'
import { RectifyModal } from './RectifyModal'
import { UnitModal } from './UnitModal'
import { catalog } from '../../core/props/catalog'
import { BiomeToggle, FileMenu, PresentOverlay, PresetToggle, ProjectTitle, ProjectsMenu } from './TopMenus'
import { useDoc } from '../store'
import { listVersions } from '../../core/doc/versions'
import { createVersion, deleteVersion, switchVersion } from '../versionActions'

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [dropActive, setDropActive] = useState(false)

  useEffect(() => {
    if (!canvasRef.current) return
    let cancelled = false
    initEditor(canvasRef.current).then(() => {
      if (!cancelled) setReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // window-level drag & drop
  useEffect(() => {
    let depth = 0
    const enter = (e: DragEvent) => {
      e.preventDefault()
      depth++
      setDropActive(true)
    }
    const over = (e: DragEvent) => e.preventDefault()
    const leave = () => {
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDropActive(false)
    }
    const drop = (e: DragEvent) => {
      e.preventDefault()
      depth = 0
      setDropActive(false)
      if (e.dataTransfer?.files.length) void handleFiles(e.dataTransfer.files)
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [])

  return (
    <div className="app">
      <canvas ref={canvasRef} className="viewport" />
      {ready && <Chrome />}
      {dropActive && <div className="drop-overlay">Drop plan photo or sauna STL</div>}
    </div>
  )
}

function Chrome() {
  const mode = useEphemeral((s) => s.mode)
  const tool = useEphemeral((s) => s.tool)
  const hint = useEphemeral((s) => s.hint)
  const liveDim = useEphemeral((s) => s.liveDim)
  const snap = useEphemeral((s) => s.snap)
  const dimInput = useEphemeral((s) => s.dimInput)
  const calibrateInput = useEphemeral((s) => s.calibrateInput)
  const dialog = useEphemeral((s) => s.dialog)
  const present = useEphemeral((s) => s.present)

  const planInputRef = useRef<HTMLInputElement>(null)
  const stlInputRef = useRef<HTMLInputElement>(null)
  const onPicked = (input: HTMLInputElement | null) => {
    if (input?.files?.length) {
      void handleFiles(input.files)
      input.value = ''
    }
  }

  if (present) return <PresentOverlay />

  return (
    <>
      <input
        ref={planInputRef}
        type="file"
        accept="image/*"
        aria-label="plan photo file input"
        style={{ display: 'none' }}
        onChange={() => onPicked(planInputRef.current)}
      />
      <input
        ref={stlInputRef}
        type="file"
        accept=".stl,.glb,.gltf"
        aria-label="sauna model file input"
        style={{ display: 'none' }}
        onChange={() => onPicked(stlInputRef.current)}
      />
      <div className="topbar">
        <ProjectsMenu />
        <ProjectTitle />
        <div className="mode-pill">
          <button className={mode === 'sketch' ? 'active' : ''} onClick={() => switchMode('sketch')}>
            Sketch
          </button>
          <button className={mode === 'design' ? 'active' : ''} onClick={() => switchMode('design')}>
            3D
          </button>
        </div>
        <button onClick={() => undo()} title="Undo (⌘Z)">
          ↩
        </button>
        <button onClick={() => redo()} title="Redo (⇧⌘Z)">
          ↪
        </button>
        <button onClick={() => planInputRef.current?.click()}>+ Plan photo</button>
        <button onClick={() => stlInputRef.current?.click()}>+ Sauna model</button>
        <PresetToggle />
        <BiomeToggle />
        <FileMenu />
        <button className="primary" onClick={() => getEditor().enterPresent()}>
          Present
        </button>
      </div>

      <div className="toolbar">
        <ToolButton id="select" label="Select" k="V" active={tool} />
        <ToolButton id="line" label="Line" k="L" active={tool} />
        <ToolButton id="rect" label="Rect" k="R" active={tool} />
        <ToolButton id="arc" label="Arc" k="A" active={tool} />
        <ToolButton id="measure" label="Measure" k="M" active={tool} />
        <ToolButton id="calibrate" label="Calibrate" k="" active={tool} />
      </div>

      <PropStrip />

      <VersionRail />

      <Properties />

      {hint && (
        <div className="hintbar">
          {hint} · Space toggles Sketch/3D · F fits view
          {mode === 'design' && ' · right-drag orbits · ⇧+drag/scroll or arrows pan'}
        </div>
      )}

      {liveDim && (
        <div className="live-dim" style={{ left: liveDim.clientX, top: liveDim.clientY }}>
          {liveDim.text}
        </div>
      )}

      {snap && (
        <div className={`snap-marker snap-${snap.kind}`} style={{ left: snap.clientX, top: snap.clientY }} />
      )}

      {dimInput && <DimInputPop key={dimInput.fields.map((f) => f.key).join()} req={dimInput} />}

      {calibrateInput && <CalibrateInput x={calibrateInput.clientX} y={calibrateInput.clientY} />}

      {dialog?.kind === 'rectify' && <RectifyModal file={dialog.file} objectUrl={dialog.objectUrl} />}
      {dialog?.kind === 'stl-units' && (
        <UnitModal
          format={dialog.format}
          name={dialog.name}
          buffer={dialog.buffer}
          sizeRaw={dialog.sizeRaw}
          triangles={dialog.triangles}
          guessedUnit={dialog.guessedUnit}
          zUpDefault={dialog.zUpDefault}
        />
      )}
    </>
  )
}

/** left-side rail for staging versions of the current project */
function VersionRail() {
  const doc = useDoc((s) => s.doc)
  const versions = listVersions(doc)
  const [armedDelete, setArmedDelete] = useState<string | null>(null)
  return (
    <div className="version-rail">
      <div className="version-title">Versions</div>
      {versions.map((v) => (
        <div key={v.id} className="menu-row">
          <button
            className={v.active ? 'active' : ''}
            onClick={() => {
              if (!v.active) switchVersion(v.id)
            }}
          >
            {v.name}
          </button>
          {!v.active && versions.length > 1 && (
            <button
              title={armedDelete === v.id ? 'Click again to delete' : 'Delete version'}
              style={armedDelete === v.id ? { color: '#e08585' } : undefined}
              onClick={() => {
                if (armedDelete === v.id) {
                  deleteVersion(v.id)
                  setArmedDelete(null)
                } else {
                  setArmedDelete(v.id)
                  setTimeout(() => setArmedDelete(null), 3000)
                }
              }}
            >
              {armedDelete === v.id ? '?' : '✕'}
            </button>
          )}
        </div>
      ))}
      <button title="Duplicate the current version to stage another option" onClick={() => createVersion()}>
        ＋
      </button>
    </div>
  )
}

/** bottom-left strip of placeable props */
function PropStrip() {
  const tool = useEphemeral((s) => s.tool)
  const armed = useEphemeral((s) => s.placeCatalogId)
  return (
    <div className="prop-strip">
      {catalog.map((c) => (
        <button
          key={c.id}
          className={tool === 'place-prop' && armed === c.id ? 'active' : ''}
          onClick={() => {
            eph().set({ placeCatalogId: c.id })
            getEditor().activate('place-prop')
          }}
        >
          {c.label}
        </button>
      ))}
    </div>
  )
}

function switchMode(target: 'sketch' | 'design') {
  const ed = getEditor()
  if (useEphemeral.getState().mode !== target) ed.toggleMode()
}

function ToolButton({ id, label, k, active }: { id: ToolId; label: string; k: string; active: ToolId }) {
  return (
    <button className={active === id ? 'active' : ''} onClick={() => getEditor().activate(id)}>
      {label}
      {k ? ` (${k})` : ''}
    </button>
  )
}

/** inline typed-dimension popover (rect W×D, line length/angle) */
function DimInputPop({ req }: { req: NonNullable<ReturnType<typeof useEphemeral.getState>['dimInput']> }) {
  const firstRef = useRef<HTMLInputElement>(null)
  const valuesRef = useRef<Record<string, string>>(
    Object.fromEntries(req.fields.map((f) => [f.key, f.value])),
  )
  useEffect(() => {
    const el = firstRef.current
    if (el) {
      el.focus()
      // caret at end so typed digits continue the number
      el.setSelectionRange(el.value.length, el.value.length)
    }
  }, [])

  const commit = () => {
    const out: Record<string, number> = {}
    for (const f of req.fields) {
      const raw = valuesRef.current[f.key] ?? ''
      const v = f.parse === 'ftin' ? parseFtIn(raw) : Number(raw)
      if (v === null || !Number.isFinite(v)) return // incomplete — keep the popover open
      out[f.key] = v
    }
    req.onCommit(out)
  }

  return (
    <div className="calib-pop" style={{ left: req.clientX, top: req.clientY }}>
      {req.fields.map((f, i) => (
        <span key={f.key} className="dim-field">
          <label>{f.label}</label>
          <input
            ref={i === 0 ? firstRef : undefined}
            defaultValue={f.value}
            onChange={(e) => (valuesRef.current[f.key] = e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit()
              if (e.key === 'Escape') eph().set({ dimInput: null })
              e.stopPropagation()
            }}
          />
        </span>
      ))}
      <button className="primary" onClick={commit}>
        ↵
      </button>
    </div>
  )
}

/** popover raised by the calibrate tool after the second click */
function CalibrateInput({ x, y }: { x: number; y: number }) {
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => inputRef.current?.focus(), [])

  const commit = () => {
    const v = parseFtIn(inputRef.current?.value ?? '')
    if (v && v > 0) {
      applyCalibration(v)
      getEditor().activate('select')
    }
  }

  return (
    <div className="calib-pop" style={{ left: x, top: y }}>
      <label>Real length:</label>
      <input
        ref={inputRef}
        placeholder={`24' 6"`}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') eph().set({ calibratePts: [], calibrateInput: null })
          e.stopPropagation()
        }}
      />
      <button className="primary" onClick={commit}>
        Set
      </button>
    </div>
  )
}
