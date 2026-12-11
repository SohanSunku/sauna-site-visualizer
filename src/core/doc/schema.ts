/**
 * Project document schema. Everything serializable, all coordinates in feet.
 * Doc 2D coords: x = east, y = north. World mapping: (x, y) -> (x, elevation, -y).
 * Binary assets (photos, STLs) live in IndexedDB keyed by SHA-256; the doc
 * stores hashes only.
 */

export interface Pt2 {
  x: number
  y: number
}

export interface Xform {
  x: number
  y: number
  /** rotation about vertical axis, radians CCW in plan view */
  rotation: number
  scale: number
}

export interface Underlay {
  id: string
  rev: number
  /** original photo blob */
  assetHash: string
  /** cached perspective-rectified blob (if rectification was performed) */
  rectifiedHash?: string
  /** homography source corners in image UV (TL, TR, BR, BL), for re-rectify */
  srcCorners?: [Pt2, Pt2, Pt2, Pt2]
  /** aspect (h/w) of the rectified image, needed to size the ground quad */
  aspect: number
  /** world width of the placed image, in feet — set by calibration */
  widthFt: number
  /** last calibration inputs, kept for display/re-run */
  calibration?: { a: Pt2; b: Pt2; distFt: number }
  transform: { x: number; y: number; rotation: number }
  opacity: number
  grayscale: boolean
  visible: boolean
}

/**
 * DXF-style polyline with per-vertex bulge (bulge = tan(arcAngle/4), 0 = straight
 * segment from this vert to the next). One primitive covers lines, polylines,
 * arcs, and closed regions.
 */
export interface SketchEntity {
  id: string
  /** bump to force scene rebuild */
  rev: number
  verts: { x: number; y: number; bulge: number }[]
  closed: boolean
}

export type RoofType = 'gable' | 'hip' | 'shed' | 'flat' | 'none'

export type Body =
  | {
      kind: 'house'
      id: string
      rev: number
      regionId: string
      wallHeightFt: number
      wallColor: string
      /**
       * Floor level of this volume. Stack volumes to build upper storeys; an
       * upper region larger than the one below reads as a cantilever. Raised
       * volumes get a floor slab whose underside is the ceiling below.
       */
      baseElevationFt?: number
      /** wall finish — 'batten' adds vertical wood slats over the wall face */
      cladding?: 'stucco' | 'batten'
      /** punched window band on this volume's solid edges */
      windows?: {
        /** which solid edges to punch; omit for all of them */
        edges?: number[]
        sillFt: number
        headFt: number
        /** width of one opening */
        widthFt: number
        /** wall pier between openings */
        spacingFt: number
      }
      /**
       * Perimeter edge indices (into the tessellated region) glazed instead of
       * solid. Any glass/open edge switches the house to framed per-edge walls.
       */
      glassEdges?: number[]
      /** perimeter edge indices left open — posts + header only (lanai, covered patio) */
      openEdges?: number[]
      /** glass tint; defaults to palette.glass */
      glassColor?: string
      /** frame / mullion / post color; defaults to palette.frameDark */
      frameColor?: string
      roof: {
        type: RoofType
        /** rise per 12 run */
        pitch: number
        overhangFt: number
        /** ridge along the long or short axis of the region's OBB */
        ridgeAxis: 'long' | 'short'
        color: string
        /** underside color — warm wood soffits read very differently from the top */
        soffitColor?: string
        /** edge band color; defaults to the roof color */
        fasciaColor?: string
      }
    }
  | {
      kind: 'deck'
      id: string
      rev: number
      regionId: string
      heightFt: number
      plankDirDeg: number
      posts: boolean
      skirt: boolean
      railEdges?: number[]
    }
  | {
      kind: 'terrain'
      id: string
      rev: number
      regionId: string
      surface: 'grass' | 'dirt' | 'gravel' | 'stone' | 'water'
      /** lift the surface — raised planters, terraces, elevated pools */
      baseElevationFt?: number
    }
  | {
      kind: 'path'
      id: string
      rev: number
      /** open polyline entity */
      entityId: string
      widthFt: number
      surface: 'gravel' | 'stone' | 'dirt'
    }

export interface PropInstance {
  id: string
  rev: number
  catalogId: string
  transform: Xform
  seed: number
  scaleJitter?: number
  /** rest on whatever surface is below (deck, terrain); default true */
  snap?: boolean
}

export interface ImportedMesh {
  id: string
  rev: number
  assetHash: string
  format: 'stl' | 'obj' | 'glb'
  name: string
  /** source units -> feet multiplier, confirmed at import */
  unitScale: number
  /** CAD exports are usually Z-up; rotate to Y-up at load when true (default) */
  zUp?: boolean
  transform: Xform
  /** manual height offset (ft) added on top of the auto-snapped base elevation */
  elevationFt?: number
  /** mirror left/right — manufacturers offer mirrored layouts */
  mirrored?: boolean
  /** rest on whatever surface is below (deck, terrain); default true */
  snap?: boolean
  styleMode: 'styled' | 'original'
  accentColor?: string
}

export interface EnvSettings {
  preset: 'day' | 'dusk'
  /** surrounding vegetation: conifer forest (default) or coastal palms */
  biome?: 'forest' | 'tropical'
  windStrength: number
  steamEnabled: boolean
  /** degrees, 0 = doc +y is true north */
  northDeg: number
}

export interface SavedView {
  id: string
  name: string
  position: [number, number, number]
  target: [number, number, number]
}

/** the swappable part of a project — everything staged in the scene */
export interface SceneSnapshot {
  underlays: Underlay[]
  sketch: SketchEntity[]
  bodies: Body[]
  props: PropInstance[]
  meshes: ImportedMesh[]
  environment: EnvSettings
}

export interface ProjectDoc {
  version: 1
  id: string
  name: string
  createdAt: number
  modifiedAt: number
  underlays: Underlay[]
  sketch: SketchEntity[]
  bodies: Body[]
  props: PropInstance[]
  meshes: ImportedMesh[]
  environment: EnvSettings
  savedViews: SavedView[]
  /** other staged versions of this project (the active one lives in the fields above) */
  versions?: { id: string; name: string; scene: SceneSnapshot }[]
  activeVersionId?: string
  activeVersionName?: string
}
