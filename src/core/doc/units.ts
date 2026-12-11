/**
 * All internal coordinates are in decimal feet.
 * This module is the single place feet <-> display strings are converted.
 */

/** Format decimal feet as `24' 6"` (inches rounded to nearest 1/2"). */
export function formatFtIn(ft: number): string {
  const sign = ft < 0 ? '-' : ''
  const abs = Math.abs(ft)
  let whole = Math.floor(abs)
  // round inches to nearest 1/2"
  let inches = Math.round((abs - whole) * 12 * 2) / 2
  if (inches >= 12) {
    whole += 1
    inches = 0
  }
  if (inches === 0) return `${sign}${whole}'`
  const inchStr = Number.isInteger(inches) ? `${inches}` : `${inches}` // 6.5 renders fine
  return `${sign}${whole}' ${inchStr}"`
}

/** Short numeric readout, e.g. for live dimensions. */
export function formatFt(ft: number): string {
  return formatFtIn(ft)
}

/**
 * Parse a user-typed length into decimal feet.
 * Accepts: `12' 6"`, `12'6"`, `12' 6 1/2"`, `12.5`, `12.5'`, `150"`, `12`
 * Returns null if unparseable.
 */
export function parseFtIn(input: string): number | null {
  const s = input.trim().replace(/’/g, "'").replace(/”/g, '"')
  if (s === '') return null

  // pure inches: `150"` or `150 in`
  let m = s.match(/^(-?[\d.]+)\s*(?:"|in\.?|inches)$/i)
  if (m) {
    const v = Number(m[1])
    return Number.isFinite(v) ? v / 12 : null
  }

  // feet + optional inches (inches may be fractional like 6 1/2)
  m = s.match(/^(-?[\d.]+)\s*(?:'|ft\.?|feet)?\s*(?:([\d.]+)(?:\s+(\d+)\s*\/\s*(\d+))?\s*(?:"|in\.?)?)?$/i)
  if (m) {
    const feet = Number(m[1])
    if (!Number.isFinite(feet)) return null
    let inches = 0
    if (m[2] !== undefined) {
      inches = Number(m[2])
      if (!Number.isFinite(inches)) return null
      if (m[3] !== undefined && m[4] !== undefined) {
        const den = Number(m[4])
        if (den === 0) return null
        inches += Number(m[3]) / den
      }
    }
    const sign = feet < 0 ? -1 : 1
    return feet + sign * (inches / 12)
  }
  return null
}
