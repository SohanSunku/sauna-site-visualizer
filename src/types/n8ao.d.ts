declare module 'n8ao' {
  import type { Camera, Scene } from 'three'
  import { Pass } from 'three/addons/postprocessing/Pass.js'

  export class N8AOPass extends Pass {
    constructor(scene: Scene, camera: Camera, width?: number, height?: number)
    camera: Camera
    configuration: {
      aoRadius: number
      distanceFalloff: number
      intensity: number
      color: unknown
      aoSamples: number
      denoiseSamples: number
      denoiseRadius: number
      halfRes: boolean
      [k: string]: unknown
    }
    setSize(width: number, height: number): void
  }
}
