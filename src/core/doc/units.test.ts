import { describe, expect, it } from 'vitest'
import { formatFtIn, parseFtIn } from './units'

describe('formatFtIn', () => {
  it('whole feet', () => expect(formatFtIn(24)).toBe(`24'`))
  it('feet and inches', () => expect(formatFtIn(24.5)).toBe(`24' 6"`))
  it('half inches', () => expect(formatFtIn(1 + 6.5 / 12)).toBe(`1' 6.5"`))
  it('rounds up to next foot', () => expect(formatFtIn(1.999)).toBe(`2'`))
  it('zero', () => expect(formatFtIn(0)).toBe(`0'`))
})

describe('parseFtIn', () => {
  it('feet-inches', () => expect(parseFtIn(`12' 6"`)).toBeCloseTo(12.5))
  it('no space', () => expect(parseFtIn(`12'6"`)).toBeCloseTo(12.5))
  it('decimal feet', () => expect(parseFtIn('12.5')).toBeCloseTo(12.5))
  it('explicit feet', () => expect(parseFtIn(`12.5'`)).toBeCloseTo(12.5))
  it('pure inches', () => expect(parseFtIn('150"')).toBeCloseTo(12.5))
  it('fractional inches', () => expect(parseFtIn(`1' 6 1/2"`)).toBeCloseTo(1 + 6.5 / 12))
  it('bare integer is feet', () => expect(parseFtIn('26')).toBe(26))
  it('curly quotes', () => expect(parseFtIn(`26’ 10”`)).toBeCloseTo(26 + 10 / 12))
  it('garbage', () => expect(parseFtIn('abc')).toBeNull())
  it('empty', () => expect(parseFtIn('')).toBeNull())
})
