import { useEffect, useRef, useState } from 'react'
import { useDoc, docActions } from '../store'
import { getEditor } from '../editor'
import { exportSauna } from '../../core/assets/pack'
import { openSaunaFile } from '../imports'
import { getPublishConfig, publishCurrent, setPublishConfig } from '../publish'
import {
  deleteProject,
  duplicateCurrent,
  listProjects,
  newProject,
  openProject,
  type ProjectMeta,
} from '../projects'

/** File menu: export/import, screenshot, publish */
export function FileMenu() {
  const [open, setOpen] = useState(false)
  const [publishState, setPublishState] = useState<'idle' | 'busy' | string>('idle')
  const [showConfig, setShowConfig] = useState(false)
  const endpointRef = useRef<HTMLInputElement>(null)
  const secretRef = useRef<HTMLInputElement>(null)
  const importRef = useRef<HTMLInputElement>(null)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false))

  const doExport = async () => {
    const doc = useDoc.getState().doc
    const blob = await exportSauna(doc)
    download(blob, `${safeName(doc.name)}.sauna`)
    setOpen(false)
  }

  const doScreenshot = async () => {
    const blob = await getEditor().captureScreenshot()
    if (blob) download(blob, `${safeName(useDoc.getState().doc.name)}.png`)
    setOpen(false)
  }

  const doPublish = async () => {
    if (!getPublishConfig()) {
      setShowConfig(true)
      return
    }
    setPublishState('busy')
    try {
      const { url } = await publishCurrent()
      await navigator.clipboard.writeText(url).catch(() => {})
      setPublishState(url)
    } catch (err) {
      setPublishState(`Error: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return (
    <div className="menu-host" ref={ref}>
      <button onClick={() => setOpen(!open)}>File ▾</button>
      {open && (
        <div className="menu">
          <button onClick={doExport}>Export .sauna</button>
          <button onClick={() => importRef.current?.click()}>Import .sauna…</button>
          <button onClick={doScreenshot}>Screenshot (PNG)</button>
          <hr />
          <button onClick={doPublish} disabled={publishState === 'busy'}>
            {publishState === 'busy' ? 'Publishing…' : 'Publish link…'}
          </button>
          <button onClick={() => setShowConfig(!showConfig)}>Publish settings…</button>
          {showConfig && (
            <div className="menu-config">
              <input
                ref={endpointRef}
                placeholder="https://sauna-visualizer.<acct>.workers.dev"
                defaultValue={getPublishConfig()?.endpoint ?? ''}
              />
              <input
                ref={secretRef}
                placeholder="publish secret"
                type="password"
                defaultValue={getPublishConfig()?.secret ?? ''}
              />
              <button
                className="primary"
                onClick={() => {
                  const endpoint = endpointRef.current?.value.trim()
                  const secret = secretRef.current?.value.trim()
                  if (endpoint && secret) {
                    setPublishConfig(endpoint, secret)
                    setShowConfig(false)
                    void doPublish()
                  }
                }}
              >
                Save & publish
              </button>
            </div>
          )}
          {typeof publishState === 'string' && publishState.startsWith('http') && (
            <div className="menu-note">
              Copied! <a href={publishState} target="_blank" rel="noreferrer">{publishState}</a>
            </div>
          )}
          {typeof publishState === 'string' && publishState.startsWith('Error') && (
            <div className="menu-note error">{publishState}</div>
          )}
        </div>
      )}
      <input
        ref={importRef}
        type="file"
        accept=".sauna"
        style={{ display: 'none' }}
        onChange={async () => {
          const file = importRef.current?.files?.[0]
          if (!file) return
          await openSaunaFile(file)
          importRef.current!.value = ''
          setOpen(false)
        }}
      />
    </div>
  )
}

/** Projects menu: switch between client sites */
export function ProjectsMenu() {
  const [open, setOpen] = useState(false)
  const [projects, setProjects] = useState<ProjectMeta[]>([])
  const currentId = useDoc((s) => s.doc.id)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false))

  useEffect(() => {
    if (open) void listProjects().then(setProjects)
  }, [open])

  return (
    <div className="menu-host" ref={ref}>
      <button onClick={() => setOpen(!open)}>Projects ▾</button>
      {open && (
        <div className="menu">
          <button
            onClick={() => {
              newProject()
              setOpen(false)
            }}
          >
            New project
          </button>
          <button
            onClick={() => {
              duplicateCurrent()
              setOpen(false)
            }}
          >
            Duplicate current
          </button>
          {projects.length > 0 && <hr />}
          {projects.map((p) => (
            <div key={p.id} className="menu-row">
              <button
                className={p.id === currentId ? 'active' : ''}
                onClick={async () => {
                  await openProject(p.id)
                  setOpen(false)
                  setTimeout(() => getEditor().fitView(), 500)
                }}
              >
                {p.name}
              </button>
              {p.id !== currentId && <DeleteButton meta={p} onDeleted={async () => setProjects(await listProjects())} />}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** two-step delete: first click arms, second click deletes */
function DeleteButton({ meta, onDeleted }: { meta: ProjectMeta; onDeleted: () => void }) {
  const [armed, setArmed] = useState(false)
  return (
    <button
      title={armed ? 'Click again to permanently delete' : 'Delete'}
      style={armed ? { color: '#e08585' } : undefined}
      onClick={async () => {
        if (!armed) {
          setArmed(true)
          setTimeout(() => setArmed(false), 3000)
          return
        }
        await deleteProject(meta.id)
        onDeleted()
      }}
    >
      {armed ? 'sure?' : '✕'}
    </button>
  )
}

/** click-to-rename project title */
export function ProjectTitle() {
  const name = useDoc((s) => s.doc.name)
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <input
        autoFocus
        defaultValue={name}
        style={{ width: 140 }}
        onBlur={(e) => {
          const v = e.target.value.trim()
          if (v && v !== name) docActions().update((d) => (d.name = v))
          setEditing(false)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') setEditing(false)
          e.stopPropagation()
        }}
      />
    )
  }
  return (
    <strong style={{ padding: '0 6px', cursor: 'text' }} title="Click to rename" onClick={() => setEditing(true)}>
      {name}
    </strong>
  )
}

/** day/dusk toggle bound to the doc environment */
export function PresetToggle() {
  const preset = useDoc((s) => s.doc.environment.preset)
  return (
    <button
      title="Toggle day / dusk lighting"
      onClick={() =>
        docActions().update((d) => {
          d.environment = { ...d.environment, preset: d.environment.preset === 'day' ? 'dusk' : 'day' }
        })
      }
    >
      {preset === 'day' ? '☀︎' : '☾'}
    </button>
  )
}

/** surrounding vegetation: conifer forest vs coastal palms */
export function BiomeToggle() {
  const biome = useDoc((s) => s.doc.environment.biome ?? 'forest')
  return (
    <button
      title={`Surroundings: ${biome} — click to swap`}
      onClick={() =>
        docActions().update((d) => {
          d.environment = { ...d.environment, biome: biome === 'forest' ? 'tropical' : 'forest' }
        })
      }
    >
      {biome === 'forest' ? '🌲' : '🌴'}
    </button>
  )
}

/** minimal overlay while presenting */
export function PresentOverlay() {
  return (
    <div className="present-overlay">
      <PresetToggle />
      <button onClick={() => getEditor().exitPresent()}>Exit ✕</button>
    </div>
  )
}

function useClickOutside(ref: React.RefObject<HTMLElement | null>, onOutside: () => void) {
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  })
}

function download(blob: Blob, filename: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

function safeName(name: string): string {
  return name.replace(/[^\w\d-]+/g, '-').replace(/^-+|-+$/g, '') || 'site'
}
