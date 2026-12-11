import * as THREE from 'three'
import type { SceneEnv } from '../scene/environment'
import { palette } from '../scene/palette'
import { globalInteriorGlow } from '../scene/uniforms'

/**
 * Day / dusk lighting presets — a lerp target for sun, hemisphere, fog and
 * the sky dome uniforms. Applied instantly (animated lerp can come later).
 */

interface Preset {
  sunColor: string
  sunIntensity: number
  sunPos: [number, number, number]
  hemiIntensity: number
  skyTop: string
  skyMid: string
  skyHorizon: string
  sunGlow: string
  glowStrength: number
  fog: string
  /** sky IBL contribution */
  envIntensity: number
  bloom: number
  bloomThreshold: number
  /** how strongly building interiors read as lit from outside */
  interiorGlow: number
  exposure: number
}

const PRESETS: Record<'day' | 'dusk', Preset> = {
  day: {
    sunColor: palette.sunWarm,
    sunIntensity: 3.0,
    sunPos: [60, 90, 40],
    hemiIntensity: 0.5,
    skyTop: palette.skyTop,
    skyMid: palette.skyMid,
    skyHorizon: palette.skyHorizon,
    sunGlow: palette.sunWarm,
    glowStrength: 0.5,
    fog: palette.skyHorizon,
    envIntensity: 0.55,
    bloom: 0.16,
    bloomThreshold: 0.9,
    interiorGlow: 0,
    exposure: 1.0,
  },
  dusk: {
    sunColor: '#ff9e5e',
    sunIntensity: 2.0,
    sunPos: [90, 28, -70],
    hemiIntensity: 0.28,
    skyTop: '#2c3a68',
    skyMid: '#7c6392',
    skyHorizon: '#f2a76e',
    sunGlow: '#ffb37a',
    glowStrength: 0.9,
    fog: '#d9a077',
    envIntensity: 0.75,
    bloom: 0.3,
    bloomThreshold: 0.78,
    interiorGlow: 1,
    exposure: 1.15,
  },
}

export function applyPreset(env: SceneEnv, name: 'day' | 'dusk') {
  const p = PRESETS[name]
  env.sun.color.set(p.sunColor)
  env.sun.intensity = p.sunIntensity
  env.sun.position.set(...p.sunPos)
  env.hemi.intensity = p.hemiIntensity
  const u = env.skyMat.uniforms
  ;(u.topColor.value as THREE.Color).set(p.skyTop)
  ;(u.midColor.value as THREE.Color).set(p.skyMid)
  ;(u.horizonColor.value as THREE.Color).set(p.skyHorizon)
  ;(u.sunGlow.value as THREE.Color).set(p.sunGlow)
  u.glowStrength.value = p.glowStrength
  ;(u.sunDir.value as THREE.Vector3).set(...p.sunPos).normalize()
  ;(env.scene.fog as THREE.Fog).color.set(p.fog)

  // sky uniforms are current, so the IBL can be re-prefiltered from them
  env.refreshEnvironment()
  env.setEnvIntensity(p.envIntensity)
  env.setBloom(p.bloom, p.bloomThreshold)
  env.renderer.toneMappingExposure = p.exposure

  // bodies read this at build time; already-built ones are updated here
  globalInteriorGlow.value = p.interiorGlow
  env.bodyGroup.traverse((o) => {
    if (o instanceof THREE.PointLight && typeof o.userData.baseIntensity === 'number') {
      o.intensity = o.userData.baseIntensity * p.interiorGlow
    }
    if (o instanceof THREE.Mesh && o.userData.interiorGlow) {
      ;(o.material as THREE.MeshBasicMaterial).opacity = 0.5 * p.interiorGlow
    }
  })
}
