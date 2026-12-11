/** Image import helpers: decode, downscale to a max edge, re-encode. */

const MAX_EDGE = 4096

export async function importImage(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file)
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height))
    if (scale >= 1 && file.type === 'image/jpeg') {
      return { blob: file, width: bmp.width, height: bmp.height }
    }
    const w = Math.round(bmp.width * scale)
    const h = Math.round(bmp.height * scale)
    const canvas = new OffscreenCanvas(w, h)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bmp, 0, 0, w, h)
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
    return { blob, width: w, height: h }
  } finally {
    bmp.close()
  }
}
