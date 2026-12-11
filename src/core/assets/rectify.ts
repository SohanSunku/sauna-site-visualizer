import type { Pt2 } from '../doc/schema'
import { computeHomography } from './homography'

/**
 * Perspective-rectify a photographed plan: given the 4 corners (in image px,
 * order TL TR BR BL) of a region known to be rectangular (the sheet border),
 * warp it once into a flat image via a WebGL fullscreen quad with projective
 * texture sampling. Returns the warped blob + its dimensions.
 */
export async function rectifyImage(
  image: Blob,
  cornersPx: [Pt2, Pt2, Pt2, Pt2],
): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(image)
  try {
    const [tl, tr, br, bl] = cornersPx
    // output size from average edge lengths, capped
    const w = Math.round((dist(tl, tr) + dist(bl, br)) / 2)
    const h = Math.round((dist(tl, bl) + dist(tr, br)) / 2)
    const cap = 4096 / Math.max(w, h)
    const outW = Math.max(8, Math.round(w * Math.min(1, cap)))
    const outH = Math.max(8, Math.round(h * Math.min(1, cap)))

    // homography: output UV (0..1, y down) -> source UV (0..1, y down)
    const dstCorners: Pt2[] = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ]
    const srcUV = cornersPx.map((p) => ({ x: p.x / bmp.width, y: p.y / bmp.height }))
    const H = computeHomography(dstCorners, srcUV)

    const blob = warpWebGL(bmp, H, outW, outH)
    return { blob: await blob, width: outW, height: outH }
  } finally {
    bmp.close()
  }
}

async function warpWebGL(bmp: ImageBitmap, H: number[], outW: number, outH: number): Promise<Blob> {
  const canvas = new OffscreenCanvas(outW, outH)
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: false })
  if (!gl) throw new Error('WebGL2 unavailable')

  const vs = `#version 300 es
    in vec2 aPos;
    out vec2 vUV;
    void main() {
      vUV = aPos * 0.5 + 0.5;
      // flip y so output row 0 is the top of the image
      vUV.y = 1.0 - vUV.y;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }`
  const fs = `#version 300 es
    precision highp float;
    uniform sampler2D uTex;
    uniform mat3 uH;
    in vec2 vUV;
    out vec4 outColor;
    void main() {
      vec3 s = uH * vec3(vUV, 1.0);
      vec2 uv = s.xy / s.z;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
        outColor = vec4(1.0);
      } else {
        outColor = texture(uTex, uv);
      }
    }`

  const prog = gl.createProgram()!
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const sh = gl.createShader(type)!
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error('shader compile: ' + gl.getShaderInfoLog(sh))
    }
    gl.attachShader(prog, sh)
  }
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error('program link: ' + gl.getProgramInfoLog(prog))
  }
  gl.useProgram(prog)

  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(prog, 'aPos')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)

  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  // sample with image-space y down; do NOT flip on upload
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  // mat3 in column-major order for GL; our H is row-major
  const hCol = new Float32Array([H[0], H[3], H[6], H[1], H[4], H[7], H[2], H[5], H[8]])
  gl.uniformMatrix3fv(gl.getUniformLocation(prog, 'uH'), false, hCol)
  gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0)

  gl.viewport(0, 0, outW, outH)
  gl.drawArrays(gl.TRIANGLES, 0, 3)

  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
}

function dist(a: Pt2, b: Pt2) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}
