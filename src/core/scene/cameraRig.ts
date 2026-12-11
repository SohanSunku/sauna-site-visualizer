import * as THREE from 'three'
import CameraControls from 'camera-controls'
import type { SceneEnv } from './environment'

CameraControls.install({ THREE })

export type ViewMode = 'sketch' | 'design'

/**
 * One CameraControls instance whose camera is swapped between an orthographic
 * top-down camera (sketch mode) and a perspective orbit camera (design mode).
 * The toggle animates: persp flies to/from a top-down pose so the swap to/from
 * ortho is imperceptible.
 */
export class CameraRig {
  readonly persp: THREE.PerspectiveCamera
  readonly ortho: THREE.OrthographicCamera
  readonly controls: CameraControls
  mode: ViewMode = 'sketch'
  private lastDesignPose: { position: THREE.Vector3; target: THREE.Vector3 } | null = null
  private transitioning = false
  private aspect = 1

  constructor(
    private env: SceneEnv,
    domElement: HTMLElement,
  ) {
    this.persp = new THREE.PerspectiveCamera(40, 1, 0.5, 3000)
    this.persp.position.set(80, 60, 80)

    this.ortho = new THREE.OrthographicCamera(-50, 50, 50, -50, -1000, 2000)
    this.ortho.position.set(0, 300, 0)
    this.ortho.up.set(0, 0, -1) // doc +y (north) reads as screen-up
    this.ortho.lookAt(0, 0, 0)

    this.controls = new CameraControls(this.ortho, domElement)
    this.controls.dollyToCursor = true
    this.applySketchConstraints()
    // start looking at origin from straight above
    this.controls.setLookAt(0, 300, 0.001, 0, 0, 0, false)
    this.controls.zoomTo(6, false)

    env.activeCamera = this.ortho
    env.setSketchMode(true)
    env.onFrame((dt) => {
      this.controls.update(dt)
    })
  }

  setSize(w: number, h: number) {
    this.aspect = w / h
    this.persp.aspect = this.aspect
    this.persp.updateProjectionMatrix()
    const halfH = 50
    this.ortho.left = -halfH * this.aspect
    this.ortho.right = halfH * this.aspect
    this.ortho.top = halfH
    this.ortho.bottom = -halfH
    this.ortho.updateProjectionMatrix()
  }

  get camera(): THREE.Camera {
    return this.mode === 'sketch' ? this.ortho : this.persp
  }

  /** Shift remaps right-drag + wheel to pan — trackpads have no middle button */
  private shiftHeld = false

  setShift(on: boolean) {
    if (this.shiftHeld === on) return
    this.shiftHeld = on
    if (this.mode === 'sketch') this.applySketchConstraints()
    else this.applyDesignConstraints()
  }

  private applySketchConstraints() {
    const c = this.controls
    c.minPolarAngle = 0
    c.maxPolarAngle = 0
    c.mouseButtons.left = CameraControls.ACTION.NONE
    c.mouseButtons.middle = CameraControls.ACTION.TRUCK
    c.mouseButtons.right = CameraControls.ACTION.TRUCK
    c.mouseButtons.wheel = CameraControls.ACTION.ZOOM
    c.touches.one = CameraControls.ACTION.NONE
    c.touches.two = CameraControls.ACTION.TOUCH_ZOOM_TRUCK
  }

  private applyDesignConstraints() {
    const c = this.controls
    c.minPolarAngle = 0.05
    c.maxPolarAngle = Math.PI / 2 - 0.02
    c.mouseButtons.left = CameraControls.ACTION.NONE
    c.mouseButtons.middle = CameraControls.ACTION.TRUCK
    c.mouseButtons.right = this.shiftHeld ? CameraControls.ACTION.TRUCK : CameraControls.ACTION.ROTATE
    c.mouseButtons.wheel = this.shiftHeld ? CameraControls.ACTION.TRUCK : CameraControls.ACTION.DOLLY
    c.touches.one = CameraControls.ACTION.NONE
    c.touches.two = CameraControls.ACTION.TOUCH_DOLLY_TRUCK
  }

  /** pan by a fraction of the current view size (arrow keys) */
  pan(nx: number, ny: number) {
    let viewH: number
    if (this.mode === 'sketch') {
      viewH = (this.ortho.top - this.ortho.bottom) / this.ortho.zoom
    } else {
      viewH = 2 * this.controls.distance * Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2))
    }
    void this.controls.truck(viewH * this.aspect * nx, viewH * ny, true)
  }

  /** toggle between sketch (ortho top) and design (perspective orbit) */
  async toggle(): Promise<ViewMode> {
    if (this.transitioning) return this.mode
    this.transitioning = true
    try {
      if (this.mode === 'sketch') await this.toDesign()
      else await this.toSketch()
    } finally {
      this.transitioning = false
    }
    return this.mode
  }

  private async toDesign() {
    // current ortho framing -> equivalent perspective top-down pose
    const target = new THREE.Vector3()
    this.controls.getTarget(target)
    const visibleH = (this.ortho.top - this.ortho.bottom) / this.ortho.zoom
    const dist = visibleH / 2 / Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2))

    this.mode = 'design'
    this.env.setSketchMode(false)

    // swap to perspective placed to match what the ortho was showing
    this.persp.up.set(0, 1, 0)
    this.controls.camera = this.persp
    this.applyDesignConstraints()
    this.controls.setLookAt(target.x, dist, target.z + 0.001, target.x, 0, target.z, false)
    this.env.activeCamera = this.persp

    // fly down to a pleasant 3/4 view (or the last design pose)
    const pose = this.lastDesignPose ?? defaultDesignPose(target, visibleH)
    await this.controls.setLookAt(
      pose.position.x, pose.position.y, pose.position.z,
      pose.target.x, pose.target.y, pose.target.z,
      true,
    )
  }

  private async toSketch() {
    // remember design pose for round-tripping
    const p = new THREE.Vector3()
    const t = new THREE.Vector3()
    this.controls.getPosition(p)
    this.controls.getTarget(t)
    this.lastDesignPose = { position: p.clone(), target: t.clone() }

    // fly up to top-down, then swap to ortho with matched framing
    const dist = Math.max(p.distanceTo(t), 40)
    await this.controls.setLookAt(t.x, dist, t.z + 0.001, t.x, 0, t.z, true)

    const visibleH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2))
    this.mode = 'sketch'
    this.env.setSketchMode(true)
    this.ortho.up.set(0, 0, -1)
    this.controls.camera = this.ortho
    this.applySketchConstraints()
    this.controls.setLookAt(t.x, 300, t.z + 0.001, t.x, 0, t.z, false)
    this.controls.zoomTo((this.ortho.top - this.ortho.bottom) / visibleH, false)
    this.env.activeCamera = this.ortho
  }

  /** fit view to a bounding box (F key) */
  async fit(box: THREE.Box3) {
    if (box.isEmpty()) return
    if (this.mode === 'sketch') {
      // manual top-down fit: fitToBox wants to rotate toward a box face,
      // which fights the locked ortho rig
      const center = box.getCenter(new THREE.Vector3())
      const size = box.getSize(new THREE.Vector3())
      const pad = 1.1
      const viewW = this.ortho.right - this.ortho.left
      const viewH = this.ortho.top - this.ortho.bottom
      const zoom = Math.min(viewW / (size.x * pad || 1), viewH / (size.z * pad || 1))
      this.controls.setLookAt(center.x, 300, center.z + 0.001, center.x, 0, center.z, true)
      await this.controls.zoomTo(zoom, true)
      return
    }
    await this.controls.fitToBox(box, true, {
      paddingLeft: 5, paddingRight: 5, paddingTop: 5, paddingBottom: 5,
    })
  }
}

function defaultDesignPose(target: THREE.Vector3, visibleH: number) {
  const d = Math.max(visibleH * 0.9, 50)
  return {
    position: new THREE.Vector3(target.x + d * 0.75, d * 0.55, target.z + d * 0.75),
    target: new THREE.Vector3(target.x, 4, target.z),
  }
}
