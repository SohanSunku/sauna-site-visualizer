# Sauna Site Visualizer

Turn a client's site photos + a photo of their dimensioned plan into a warm,
animated 3D scene with the manufacturer's sauna placed in it — for screen-shares
on sales calls and shareable web links.

## Develop

```sh
npm install
npm run dev        # editor at http://localhost:5173
npm test           # unit tests
npm run build      # production build (editor + viewer) into dist/
```

## Workflow

1. **+ Plan photo** → click the 4 sheet corners → the photo is perspective-
   rectified onto the ground plane.
2. **Calibrate** → click both ends of a printed dimension, type its length.
3. Trace with **Rect (R)** / **Line (L)** / **Arc (A)**; select a region →
   *Make house / deck / terrain*; open polylines → *Make path*. Typing digits
   mid-draw gives exact feet-inches input.
4. **+ Sauna STL** → confirm units → drag into place (R rotates).
5. Scatter props from the bottom strip (redwoods, pines, oaks, shrubs, rocks,
   water tank, bench).
6. **Space** toggles sketch ↔ 3D. ☀︎/☾ toggles day/dusk. **Present** goes
   fullscreen with a slow auto-orbit for screen-sharing.
7. **File → Publish link…** uploads the scene and returns a URL clients can
   open on any device.

## Publishing (Cloudflare) — one-time setup

The worker serves the app, stores published scenes in R2, and serves the
lightweight viewer at `/v/{id}`.

```sh
npx wrangler login
npx wrangler r2 bucket create sauna-scenes
npx wrangler secret put PUBLISH_SECRET     # pick any long passphrase
npm run build
npx wrangler deploy
```

Then in the editor: **File → Publish link…** and enter your worker URL
(`https://sauna-visualizer.<account>.workers.dev`) and that secret. Both are
remembered locally. Re-deploys after code changes are just
`npm run build && npx wrangler deploy`; published links keep working
(scenes live in R2, and old links pick up viewer improvements automatically).

To test the publish loop locally: `npm run build && npx wrangler dev`
(uses `.dev.vars`, secret `dev-secret`, and a local R2 simulator).

## Layout

- `src/core/` — doc schema, geometry builders, scene/lighting, fx (shared by editor + viewer)
- `src/editor/` — tools, snapping, stores, React chrome
- `src/viewer/` — the published-link viewer (`viewer.html`)
- `worker/` — Cloudflare Worker (publish API + static hosting)
