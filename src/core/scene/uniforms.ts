/**
 * Shared shader uniforms, in their own module so fx/prop code can import them
 * without pulling in the whole SceneEnv (avoids import cycles).
 */

/** clock, advanced each frame by SceneEnv */
export const globalTime = { value: 0 }

/** wind strength 0..1, synced from the doc's environment settings */
export const globalWind = { value: 0.5 }

/**
 * How lit the buildings read from outside: 0 in daylight, 1 at dusk. Drives the
 * warm glow planes behind glazing and the interior lights that spill out of
 * open sides. Set by the lighting preset, read at build time by new bodies.
 */
export const globalInteriorGlow = { value: 0 }
