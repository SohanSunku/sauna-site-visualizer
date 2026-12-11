/**
 * Cloudflare Worker: serves the built app (static assets), stores published
 * scenes in R2, and serves them back to the viewer.
 *
 *   POST /api/publish        body = .sauna zip, auth: Bearer <PUBLISH_SECRET>
 *   GET  /api/scene/:id      the stored zip
 *   GET  /v/:id              viewer page (rewrites to /viewer.html)
 *   *                        static assets (editor at /)
 */

// minimal CF runtime types so the worker builds without @cloudflare/workers-types
interface R2Object {
  body: ReadableStream
}
interface R2Bucket {
  put(key: string, value: ArrayBuffer): Promise<unknown>
  get(key: string): Promise<R2Object | null>
}
interface Fetcher {
  fetch(request: Request): Promise<Response>
}

export interface Env {
  SCENES: R2Bucket
  ASSETS: Fetcher
  PUBLISH_SECRET: string
}

const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

function makeId(len = 10): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len))
  let id = ''
  for (const b of bytes) id += ID_ALPHABET[b % ID_ALPHABET.length]
  return id
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (request.method === 'OPTIONS' && url.pathname === '/api/publish') {
      return new Response(null, { headers: CORS })
    }

    if (request.method === 'POST' && url.pathname === '/api/publish') {
      const auth = request.headers.get('Authorization') ?? ''
      if (!env.PUBLISH_SECRET || auth !== `Bearer ${env.PUBLISH_SECRET}`) {
        return json({ error: 'unauthorized' }, 401)
      }
      const body = await request.arrayBuffer()
      if (body.byteLength < 100 || body.byteLength > 200 * 1024 * 1024) {
        return json({ error: 'bad size' }, 400)
      }
      const id = makeId()
      await env.SCENES.put(`scenes/${id}.sauna`, body)
      return json({ id, url: `${url.origin}/v/${id}` })
    }

    const sceneMatch = url.pathname.match(/^\/api\/scene\/([a-z0-9]+)$/)
    if (request.method === 'GET' && sceneMatch) {
      const obj = await env.SCENES.get(`scenes/${sceneMatch[1]}.sauna`)
      if (!obj) return json({ error: 'not found' }, 404)
      return new Response(obj.body, {
        headers: {
          'Content-Type': 'application/octet-stream',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      })
    }

    // viewer route: /v/{id} -> viewer.html (the page reads the id from the URL)
    if (request.method === 'GET' && /^\/v\/[a-z0-9]+$/.test(url.pathname)) {
      // static assets serve .html under clean URLs (auto html_handling)
      const asset = await env.ASSETS.fetch(new Request(`${url.origin}/viewer`, { headers: request.headers }))
      return new Response(asset.body, {
        status: asset.status,
        headers: asset.headers,
      })
    }

    return env.ASSETS.fetch(request)
  },
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  })
}
