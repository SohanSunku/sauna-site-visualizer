/**
 * Curated palette — colors sampled from the client site photos (Mendocino):
 * sage board-and-batten siding, weathered redwood decking, ochre duff ground,
 * deep conifer greens, warm dry-grass. The whole art style hangs on staying
 * inside this palette.
 */
export const palette = {
  // ground / terrain
  duff: '#b98d5f',
  dryGrass: '#c9b26b',
  groundGrass: '#7fa658',
  grass: '#8faf5e',
  dirt: '#a8825a',
  gravel: '#b0a89a',
  water: '#5f9ea8',
  waterDeep: '#417d88',
  stone: '#bdb7ab',

  // built
  sageSiding: '#8a9a4e',
  sageDark: '#6d7c3c',
  roofBrown: '#6b5847',
  roofDark: '#4f4238',
  redwood: '#9c6b4f',
  weatheredDeck: '#a58a70',
  deckPost: '#8a6f56',
  trim: '#3d3a33',

  // modern coastal (Banyan Bay reference): white stucco, dark frames, wood soffits
  stucco: '#ece8df',
  stuccoWarm: '#ded7c9',
  frameDark: '#31312e',
  glass: '#a6c6cf',
  soffit: '#a97a4c',
  teak: '#8d6440',
  thatch: '#c0a06a',

  // vegetation
  conifer: '#3f6b47',
  coniferDark: '#2e5138',
  oakGreen: '#5d7d4a',
  shrub: '#6f8f55',
  trunk: '#7a5f49',
  palmFrond: '#4e7f46',
  palmFrondDark: '#3a6339',
  palmTrunk: '#93795c',

  // sauna / accent
  cedar: '#b07d54',
  cedarLight: '#c99a6e',
  accent: '#d97742',

  // sky
  skyTop: '#3f7ec6',
  skyMid: '#9ecdec',
  skyHorizon: '#eef3e0',
  sunWarm: '#ffe8c6',
  hemiSky: '#bcd6e4',
  hemiGround: '#a3b47e',
} as const

export type PaletteColor = keyof typeof palette
