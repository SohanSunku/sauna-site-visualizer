import * as THREE from 'three'
import { palette } from '../scene/palette'
import { globalTime } from '../scene/uniforms'

/**
 * Pond water: glossy standard material with animated color ripples, a moving
 * normal perturbation (so the sun highlight shimmers across the surface) and
 * thresholded sparkle glints. All injected via onBeforeCompile.
 */
export function makeWaterMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.water),
    roughness: 0.12,
    metalness: 0,
    // reflects the sky IBL — the pool is the brightest thing in the references
    envMapIntensity: 1.6,
  })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = globalTime as { value: number }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWpos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vWpos = (modelMatrix * vec4(position, 1.0)).xyz;`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         varying vec3 vWpos;`,
      )
      // shimmer: bend the view-space normal with travelling waves
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
         {
           float nx = sin(vWpos.x * 1.9 + uTime * 1.3) * 0.10
                    + sin(vWpos.x * 4.7 - uTime * 2.1 + vWpos.z * 1.3) * 0.06;
           float nz = sin(vWpos.z * 2.3 - uTime * 1.1) * 0.10
                    + cos(vWpos.z * 5.1 + uTime * 1.7 + vWpos.x * 0.9) * 0.06;
           normal = normalize(normal + vec3(nx, nz, 0.0));
         }`,
      )
      // color ripples + sparkle glints
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         {
           float r1 = sin(vWpos.x * 1.7 + uTime * 0.9) * sin(vWpos.z * 1.3 - uTime * 0.7);
           float r2 = sin(vWpos.x * 0.6 - uTime * 0.4 + vWpos.z * 0.8);
           float ripple = 0.5 + 0.25 * r1 + 0.15 * r2;
           vec3 deep = vec3(${hex3(palette.waterDeep)});
           diffuseColor.rgb = mix(deep, diffuseColor.rgb, clamp(ripple, 0.0, 1.0));
           float sp = sin(vWpos.x * 3.9 + uTime * 2.2) * sin(vWpos.z * 3.3 - uTime * 1.8)
                    * sin(vWpos.x * 1.1 - uTime * 0.6 + vWpos.z * 2.1);
           diffuseColor.rgb += vec3(0.9, 0.95, 1.0) * pow(max(sp, 0.0), 16.0) * 0.45;
         }`,
      )
  }
  return mat
}

function hex3(hex: string): string {
  const c = new THREE.Color(hex)
  return `${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)}`
}
