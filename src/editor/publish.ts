import { exportSauna } from '../core/assets/pack'
import { useDoc } from './store'

/**
 * Publish the current scene: zip it and POST to the Cloudflare worker.
 * The endpoint + secret are configured once and kept in localStorage.
 */

const KEY_ENDPOINT = 'publish:endpoint'
const KEY_SECRET = 'publish:secret'

export function getPublishConfig(): { endpoint: string; secret: string } | null {
  const endpoint = localStorage.getItem(KEY_ENDPOINT)
  const secret = localStorage.getItem(KEY_SECRET)
  if (!endpoint || !secret) return null
  return { endpoint, secret }
}

export function setPublishConfig(endpoint: string, secret: string) {
  localStorage.setItem(KEY_ENDPOINT, endpoint.replace(/\/+$/, ''))
  localStorage.setItem(KEY_SECRET, secret)
}

export async function publishCurrent(): Promise<{ url: string }> {
  const config = getPublishConfig()
  if (!config) throw new Error('not configured')
  const doc = useDoc.getState().doc
  const zip = await exportSauna(doc)
  const res = await fetch(`${config.endpoint}/api/publish`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.secret}`,
      'Content-Type': 'application/octet-stream',
    },
    body: zip,
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`publish failed (${res.status}): ${text.slice(0, 200)}`)
  }
  const data = (await res.json()) as { id: string; url: string }
  return { url: data.url }
}
