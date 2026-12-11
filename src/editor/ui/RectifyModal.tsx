import { useRef, useState } from 'react'
import type { Pt2 } from '../../core/doc/schema'
import { finishRectify, finishRectifySkip } from '../imports'
import { eph } from '../ephemeral'
import { getEditor } from '../editor'

const LABELS = ['top-left', 'top-right', 'bottom-right', 'bottom-left']

/**
 * Click the 4 corners of the sheet border (TL, TR, BR, BL) to rectify a
 * photographed plan. "Use as-is" skips the warp for already-flat scans.
 */
export function RectifyModal({ file, objectUrl }: { file: Blob; objectUrl: string }) {
  const imgRef = useRef<HTMLImageElement>(null)
  const [corners, setCorners] = useState<Pt2[]>([])
  const [busy, setBusy] = useState(false)

  const close = () => {
    URL.revokeObjectURL(objectUrl)
    eph().set({ dialog: null })
  }

  const onClick = (e: React.MouseEvent) => {
    if (corners.length >= 4 || !imgRef.current) return
    const r = imgRef.current.getBoundingClientRect()
    const img = imgRef.current
    const px = ((e.clientX - r.left) / r.width) * img.naturalWidth
    const py = ((e.clientY - r.top) / r.height) * img.naturalHeight
    setCorners([...corners, { x: px, y: py }])
  }

  const displayPos = (c: Pt2) => {
    const img = imgRef.current
    if (!img) return { left: 0, top: 0 }
    const r = img.getBoundingClientRect()
    const stage = img.parentElement!.getBoundingClientRect()
    return {
      left: (c.x / img.naturalWidth) * r.width + (r.left - stage.left),
      top: (c.y / img.naturalHeight) * r.height + (r.top - stage.top),
    }
  }

  const confirm = async () => {
    if (corners.length !== 4) return
    setBusy(true)
    try {
      await finishRectify(file, corners as [Pt2, Pt2, Pt2, Pt2])
      URL.revokeObjectURL(objectUrl)
      // flow straight into calibration against the freshly placed underlay
      getEditor().activate('calibrate')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h2>Straighten the plan</h2>
        <p className="sub">
          Click the 4 corners of the sheet (or any known rectangle on the drawing) in order:{' '}
          <b>{corners.length < 4 ? LABELS[corners.length] : 'done'}</b>
          {corners.length < 4 ? ' next' : ' — looks good?'}
        </p>
        <div className="rectify-stage" onClick={onClick}>
          <img ref={imgRef} src={objectUrl} alt="plan to rectify" draggable={false} />
          {corners.map((c, i) => (
            <div key={i} className="corner-dot" style={displayPos(c)}>
              {i + 1}
            </div>
          ))}
        </div>
        <div className="actions">
          <button onClick={close}>Cancel</button>
          <button onClick={() => setCorners([])} disabled={corners.length === 0}>
            Reset corners
          </button>
          <button
            onClick={async () => {
              setBusy(true)
              await finishRectifySkip(file)
              URL.revokeObjectURL(objectUrl)
            }}
            disabled={busy}
          >
            Use as-is (already flat)
          </button>
          <button className="primary" onClick={confirm} disabled={corners.length !== 4 || busy}>
            {busy ? 'Rectifying…' : 'Rectify & place'}
          </button>
        </div>
      </div>
    </div>
  )
}
