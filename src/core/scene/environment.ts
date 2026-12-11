import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { VignetteShader } from 'three/addons/shaders/VignetteShader.js'
import { N8AOPass } from 'n8ao'
import { palette } from './palette'
import { globalTime } from './uniforms'

export { globalTime, globalWind } from './uniforms'

export type Quality = 'full' | 'lite'

/**
 * Owns the renderer, scene, lights, sky, ground, post chain and frame loop.
 * One instance shared by editor and viewer ('lite' quality: no AO/SMAA,
 * smaller shadow map — for phones opening published links).
 */
export class SceneEnv {
  readonly renderer: THREE.WebGLRenderer
  readonly scene: THREE.Scene

  /** groups the reconciler populates */
  readonly underlayGroup = new THREE.Group()
  readonly sketchGroup = new THREE.Group()
  readonly bodyGroup = new THREE.Group()
  readonly meshGroup = new THREE.Group()
  readonly propGroup = new THREE.Group()
  /** transient tool previews, never in the doc */
  readonly previewGroup = new THREE.Group()

  readonly sun: THREE.DirectionalLight
  readonly hemi: THREE.HemisphereLight
  readonly grid: THREE.Group
  readonly ground: THREE.Mesh
  readonly skyMat: THREE.ShaderMaterial
  /** forest ring + grass tufts, shown outside sketch mode */
  ambient!: THREE.Group
  private ambientBuilt = false

  private composer: EffectComposer
  private renderPass: RenderPass
  private aoPass: { enabled: boolean; camera: THREE.Camera; setSize(w: number, h: number): void } | null = null
  private smaaPass: SMAAPass | null = null
  private bloomPass: UnrealBloomPass | null = null

  /** IBL: the sky dome, prefiltered — gives glass and water something to reflect */
  private pmrem: THREE.PMREMGenerator | null = null
  private envRT: THREE.WebGLRenderTarget | null = null
  private envScene: THREE.Scene | null = null

  private frameCbs: ((dt: number, t: number) => void)[] = []
  private clock = new THREE.Clock()
  private disposed = false
  private sketchMode = true

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly quality: Quality = 'full',
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'lite' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    // ACES reads closer to the arch-viz references than AgX: deeper contrast,
    // warm highlight rolloff instead of AgX's desaturation
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap

    this.scene = new THREE.Scene()

    // --- sky: gradient dome, art-directable ---
    const sky = makeSkyDome()
    this.skyMat = sky.material as THREE.ShaderMaterial
    this.scene.add(sky)
    // starts beyond the ambient tree ring: an estate viewed from outside should
    // stay crisp, with haze only on the far background
    this.scene.fog = new THREE.Fog(new THREE.Color(palette.skyHorizon), 600, 2200)

    // second dome sharing the same material (and therefore the same uniforms)
    // lives in its own scene purely as the PMREM source
    this.envScene = new THREE.Scene()
    const envDome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), this.skyMat)
    this.envScene.add(envDome)
    this.pmrem = new THREE.PMREMGenerator(this.renderer)
    this.pmrem.compileEquirectangularShader()
    this.refreshEnvironment()
    this.scene.environmentIntensity = 0.5

    // --- lights ---
    this.sun = new THREE.DirectionalLight(new THREE.Color(palette.sunWarm), 3.0)
    this.sun.position.set(60, 90, 40)
    this.sun.castShadow = true
    const shadowRes = quality === 'full' ? 4096 : 2048
    this.sun.shadow.mapSize.set(shadowRes, shadowRes)
    this.sun.shadow.normalBias = 0.1
    this.sun.shadow.bias = -0.0002
    this.sun.shadow.camera.near = 10
    this.sun.shadow.camera.far = 400
    setShadowExtent(this.sun, 120)
    this.scene.add(this.sun)
    this.scene.add(this.sun.target)

    this.hemi = new THREE.HemisphereLight(
      new THREE.Color(palette.hemiSky),
      new THREE.Color(palette.hemiGround),
      0.9,
    )
    this.scene.add(this.hemi)

    // --- ground: soft green meadow ---
    const groundGeo = new THREE.CircleGeometry(800, 64)
    const groundMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.groundGrass),
      roughness: 1,
      metalness: 0,
    })
    this.ground = new THREE.Mesh(groundGeo, groundMat)
    this.ground.rotation.x = -Math.PI / 2
    this.ground.position.y = -0.05
    this.ground.receiveShadow = true
    this.ground.name = 'ground'
    this.scene.add(this.ground)

    // --- sketch grid (1 ft minor, 10 ft major), shown in sketch mode only ---
    this.grid = makeGrid()
    this.scene.add(this.grid)

    // --- ambient set dressing: forest ring + wind-blown grass (3D modes only) ---
    this.ambient = new THREE.Group()
    this.ambient.name = 'ambient'
    this.ambient.visible = false
    this.scene.add(this.ambient)
    // built lazily on first 3D toggle so sketch-first startup stays snappy

    for (const g of [
      this.underlayGroup,
      this.sketchGroup,
      this.bodyGroup,
      this.meshGroup,
      this.propGroup,
      this.previewGroup,
    ]) {
      this.scene.add(g)
    }

    // --- post chain ---
    const size = new THREE.Vector2(canvas.clientWidth || 800, canvas.clientHeight || 600)
    this.composer = new EffectComposer(this.renderer)
    this.renderPass = new RenderPass(this.scene, new THREE.PerspectiveCamera())
    this.composer.addPass(this.renderPass)
    if (quality === 'full') {
      const ao = new N8AOPass(this.scene, this.renderPass.camera, size.x, size.y)
      ao.configuration.aoRadius = 2.5
      ao.configuration.intensity = 2.0
      ao.configuration.distanceFalloff = 3.0
      // OutputPass does the color conversion — n8ao must not gamma-correct too
      ao.configuration.gammaCorrection = false
      ao.enabled = false // AO renders the scene itself; swapped with renderPass in design mode
      this.aoPass = ao
      this.composer.addPass(ao)
      this.smaaPass = new SMAAPass()
      this.composer.addPass(this.smaaPass)
      // gentle by day, opened up at dusk so lit interiors and the pool bloom
      this.bloomPass = new UnrealBloomPass(size, 0.18, 0.7, 0.85)
      this.composer.addPass(this.bloomPass)
      const vignette = new ShaderPass(VignetteShader)
      vignette.uniforms.offset.value = 0.98
      vignette.uniforms.darkness.value = 1.05
      this.composer.addPass(vignette)
    }
    this.composer.addPass(new OutputPass())

    this.renderer.setAnimationLoop(() => this.frame())
  }

  /**
   * Re-prefilter the sky into the scene's environment map. Cheap enough to call
   * on every preset change (the dome is 10 units across, 32x16 segments).
   */
  refreshEnvironment() {
    if (!this.pmrem || !this.envScene) return
    this.envRT?.dispose()
    this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 100)
    this.scene.environment = this.envRT.texture
  }

  /** how much the sky contributes as ambient/reflection (0 = lights only) */
  setEnvIntensity(v: number) {
    this.scene.environmentIntensity = v
  }

  setBloom(strength: number, threshold = 0.85) {
    if (!this.bloomPass) return
    this.bloomPass.strength = strength
    this.bloomPass.threshold = threshold
  }

  /** register a per-frame callback (camera update, animations) */
  onFrame(cb: (dt: number, t: number) => void): () => void {
    this.frameCbs.push(cb)
    return () => {
      this.frameCbs = this.frameCbs.filter((c) => c !== cb)
    }
  }

  activeCamera: THREE.Camera | null = null

  private frame() {
    if (this.disposed) return
    const dt = this.clock.getDelta()
    const t = this.clock.elapsedTime
    globalTime.value = t
    for (const cb of this.frameCbs) cb(dt, t)
    if (!this.activeCamera) return
    this.renderPass.camera = this.activeCamera
    if (this.aoPass) {
      this.aoPass.camera = this.activeCamera
      // AO only in perspective modes: on the flat plan view it just adds noise
      const useAO = !this.sketchMode
      this.aoPass.enabled = useAO
      this.renderPass.enabled = !useAO
    }
    this.composer.render()
  }

  setSize(w: number, h: number) {
    this.renderer.setSize(w, h, false)
    this.composer.setSize(w, h)
    this.aoPass?.setSize(w, h)
  }

  /** synchronous single frame (screenshot capture) */
  renderOnce() {
    this.frame()
  }

  private biome: 'forest' | 'tropical' = 'forest'

  /** swap the surrounding vegetation; rebuilds the ring if it is already up */
  setBiome(biome: 'forest' | 'tropical') {
    if (biome === this.biome) return
    this.biome = biome
    if (this.ambientBuilt) {
      this.ambient.clear()
      this.ambientBuilt = false
      if (this.ambient.visible) this.buildAmbient()
    }
  }

  private buildAmbient() {
    if (this.ambientBuilt) return
    this.ambientBuilt = true
    // lazy import keeps the module graph cycle-free at init
    void import('./ambient').then(({ buildForest, buildGrass }) => {
      this.ambient.add(buildForest(this.quality, this.biome))
      this.ambient.add(buildGrass(this.quality))
    })
  }

  setSketchMode(on: boolean) {
    this.sketchMode = on
    this.grid.visible = on
    if (!on) this.buildAmbient()
    this.ambient.visible = !on
  }

  dispose() {
    this.disposed = true
    this.renderer.setAnimationLoop(null)
    this.envRT?.dispose()
    this.pmrem?.dispose()
    this.renderer.dispose()
  }
}

/** widen/aim the sun's ortho shadow camera around the scene */
export function setShadowExtent(sun: THREE.DirectionalLight, half: number) {
  const cam = sun.shadow.camera
  cam.left = -half
  cam.right = half
  cam.top = half
  cam.bottom = -half
  cam.updateProjectionMatrix()
}

function makeSkyDome(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(1000, 32, 16)
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(palette.skyTop) },
      midColor: { value: new THREE.Color(palette.skyMid) },
      horizonColor: { value: new THREE.Color(palette.skyHorizon) },
      sunDir: { value: new THREE.Vector3(60, 90, 40).normalize() },
      sunGlow: { value: new THREE.Color(palette.sunWarm) },
      glowStrength: { value: 0.5 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      uniform vec3 sunGlow;
      uniform float glowStrength;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        // three-stop gradient: warm horizon, airy mid band, saturated zenith
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.32, h));
        col = mix(col, topColor, smoothstep(0.22, 0.85, h));
        vec3 nd = normalize(vDir);
        float s = clamp(dot(nd, normalize(sunDir)), 0.0, 1.0);
        col += sunGlow * pow(s, 20.0) * glowStrength;      // sun halo
        col += sunGlow * pow(s, 200.0) * glowStrength * 1.6; // hot core
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'sky'
  return mesh
}

function makeGrid(): THREE.Group {
  const g = new THREE.Group()
  g.name = 'grid'
  const minor = new THREE.GridHelper(200, 200, 0x000000, 0x000000)
  ;(minor.material as THREE.LineBasicMaterial).transparent = true
  ;(minor.material as THREE.LineBasicMaterial).opacity = 0.06
  const major = new THREE.GridHelper(200, 20, 0x000000, 0x000000)
  ;(major.material as THREE.LineBasicMaterial).transparent = true
  ;(major.material as THREE.LineBasicMaterial).opacity = 0.14
  minor.position.y = 0.01
  major.position.y = 0.012
  g.add(minor, major)
  return g
}
