# AGENTS.md

Orientation for anyone, human or AI agent, picking up this project. See
`README.md` for the user workflow and Cloudflare setup.

## What this is

A browser tool for a sauna company. Trace a client's site plan in 2D, turn the
traced regions into a stylized 3D scene, place a sauna model in it, then present
it on a call or publish a view-only web link.

There are two front ends and one small backend:

| Part | Entry | Served at |
| --- | --- | --- |
| Editor (the "CAD" site) | `index.html` → `src/editor/main.tsx` | `/` |
| Viewer (what clients open) | `viewer.html` → `src/viewer/main.ts` | `/v/{id}` |
| Cloudflare Worker + R2 | `worker/index.ts` | `/api/publish`, `/api/scene/{id}` |

## Getting started

```sh
npm install
npm run dev        # editor at http://localhost:5173
npm test           # vitest unit tests
npm run typecheck  # covers src/ only, not worker/
npm run build      # typecheck + production build into dist/
```

The editor works with no backend. To exercise publishing locally, create a
git-ignored `.dev.vars` file containing `PUBLISH_SECRET=dev-secret`, then:

```sh
npm run build && npx wrangler dev
```

In the editor, use **File → Publish settings…** with the URL wrangler prints
(no trailing slash) and `dev-secret`.

To deploy, use your own Cloudflare account and follow the README. Access to this
repo does not grant access to any existing deployment, its secret or its scenes.
`wrangler deploy` ships whatever is in `dist/`, so always build first.

## Code map

- `src/core/`: shared by editor and viewer. Must not import from `src/editor/`.
  - `doc/schema.ts`: the project document. Read this first.
  - `geometry/`: polylines with arcs, and builders for houses, decks, terrain, paths
  - `props/`: catalog and procedural generators (trees, rocks, furniture)
  - `scene/`, `fx/`: renderer, cameras, lighting, textures, water, steam, clouds
  - `assets/`: IndexedDB storage, photo rectification, STL parsing, `.sauna` files
- `src/editor/`: `editor.ts` (setup, shortcuts), `store.ts` (undoable document),
  `ephemeral.ts` (UI state), `reconciler.ts` (document → scene), `tools/`,
  `snap/`, `ui/` (React)
- `src/viewer/`: `buildScene.ts` builds the scene from a published file
- `models/`: sample sauna models to import by hand; the app does not load them
- `pics/`: client reference images; the app does not load them
- `scripts/make-*.mjs`: generate the two `.sauna` projects in the repo root.
  Open those with **File → Import .sauna…** for a realistic example

## How it fits together

1. Tools and UI change the document through actions in `store.ts`.
2. `Reconciler` watches the document and rebuilds only the objects whose build
   key changed. Transforms and other cheap properties are applied in place.
3. Projects autosave to IndexedDB, about a second after an edit.
4. Publishing zips the document and its assets into a `.sauna` file and stores
   it in R2. The viewer downloads and renders that file.

React draws only the interface. The 3D scene is plain three.js.

## Conventions

- **Coordinates:** the document is in feet, x = east and y = north. A document
  point `(x, y)` maps to world `(x, elevation, -y)`.
- **Document changes** go through store actions, which bump `rev` where needed.
  Keep UI state in `ephemeral.ts`, so undo never touches it.
- **Assets** are stored by SHA-256 hash; the document holds only hashes.
- **Compatibility:** saved projects and published links contain old documents.
  Make new schema fields optional with a default.
- **Two render paths:** imported models, props, underlays and steam are set up
  separately in `editor/reconciler.ts` and `viewer/buildScene.ts`. Change both,
  or published links will not match the editor.
- **New prop:** add a generator in `props/generators.ts` and an entry in
  `props/catalog.ts`.
- **Visual style:** warm, premium diorama. Avoid outlines and cartoon shading.
- `three` is pinned to an exact version; upgrade it deliberately.

## Gotchas

- Image textures from `createImageBitmap` ignore `flipY`. Decode with
  `imageOrientation: 'flipY'` and set `tex.flipY = false`.
- Prop geometry and materials are shared between instances. Do not dispose them
  when removing one instance.
- Importing a `.sauna` file keeps its project ID, so it replaces a project with
  the same ID in that browser. Duplicate the project first to keep both.
- Projects exist only in the browser that made them. Use **File → Export
  .sauna** to back up or move one.
- Each publish creates a new link and the app keeps no list of past links.
- Published links have no login. Anyone with one can also download the full
  project, including plan photos, from `/api/scene/{id}`.

## Before finishing a change

Run `npm test` and `npm run build`. For visual changes, check the editor in both
sketch and 3D modes, in day and dusk, and check a published link too.

## Client material

This repo contains real client material: site photos and renderings in `pics/`,
and the Banyan Bay and Olive Residence projects. The repo is public, so
check with the owner before adding more. Never commit `.dev.vars` or other
secrets.
