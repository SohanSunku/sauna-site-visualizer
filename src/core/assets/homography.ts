import type { Pt2 } from '../doc/schema'

/**
 * Direct linear transform: find the 3x3 homography H (h33 = 1) such that
 * H * [dst_i, 1] ~ [src_i, 1] for the four corner correspondences.
 * Used to map output (rectified) UVs back into the source photo for sampling.
 * No OpenCV — an 8x8 linear solve.
 */
export function computeHomography(dst: Pt2[], src: Pt2[]): number[] {
  if (dst.length !== 4 || src.length !== 4) throw new Error('need exactly 4 point pairs')
  // coincident corners make the system rank-deficient in confusing ways — reject early
  for (const pts of [dst, src]) {
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        if (Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < 1e-9) {
          throw new Error('degenerate corner configuration')
        }
      }
    }
  }
  // unknowns: h11 h12 h13 h21 h22 h23 h31 h32
  const A: number[][] = []
  const b: number[] = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = dst[i]
    const { x: u, y: v } = src[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
    b.push(u)
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y])
    b.push(v)
  }
  const h = solveLinear(A, b)
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1]
}

export function applyHomography(H: number[], p: Pt2): Pt2 {
  const w = H[6] * p.x + H[7] * p.y + H[8]
  return {
    x: (H[0] * p.x + H[1] * p.y + H[2]) / w,
    y: (H[3] * p.x + H[4] * p.y + H[5]) / w,
  }
}

/** Gaussian elimination with partial pivoting. */
function solveLinear(A: number[][], b: number[]): number[] {
  const n = A.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let col = 0; col < n; col++) {
    // pivot
    let best = col
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[best][col])) best = r
    }
    if (Math.abs(M[best][col]) < 1e-12) throw new Error('degenerate corner configuration')
    ;[M[col], M[best]] = [M[best], M[col]]
    // eliminate
    for (let r = 0; r < n; r++) {
      if (r === col) continue
      const f = M[r][col] / M[col][col]
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c]
    }
  }
  return M.map((row, i) => row[n] / M[i][i])
}
