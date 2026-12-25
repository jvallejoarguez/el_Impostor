import { describe, expect, it } from 'vitest'
import { christmasHomeOpen } from '../src/homeSeason.js'

describe('Christmas home', () => {
  // Local dates on purpose: the season follows the visitor's own clock.
  it('opens at midnight on 25 December and lasts through 2 January', () => {
    expect(christmasHomeOpen(new Date(2026, 11, 24, 23, 59, 59))).toBe(false)
    expect(christmasHomeOpen(new Date(2026, 11, 25, 0, 0, 0))).toBe(true)
    expect(christmasHomeOpen(new Date(2026, 11, 31, 23, 59, 59))).toBe(true)
    expect(christmasHomeOpen(new Date(2027, 0, 1))).toBe(true)
    expect(christmasHomeOpen(new Date(2027, 0, 2, 23, 59, 59))).toBe(true)
    expect(christmasHomeOpen(new Date(2027, 0, 3, 0, 0, 0))).toBe(false)
  })
  it('comes back every year and stays away the rest of it', () => {
    expect(christmasHomeOpen(new Date(2030, 11, 28))).toBe(true)
    for (let month = 1; month < 11; month++) expect(christmasHomeOpen(new Date(2027, month, 1))).toBe(false)
    expect(christmasHomeOpen(new Date(2027, 11, 2))).toBe(false)
    expect(christmasHomeOpen(new Date(2027, 0, 25))).toBe(false)
  })
})
