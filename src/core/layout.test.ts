import { describe, expect, it } from 'vitest'
import { DEFAULT_CELLS, DEFAULT_PACK } from './catalog'
import { buildPackLayout } from './layout'

describe('pack layout & nickel router', () => {
  const p42a = DEFAULT_CELLS[0]

  it('places all 52 cells for default 13S4P pack and calculates positive nickel length', () => {
    const layout = buildPackLayout(DEFAULT_PACK, p42a)
    expect(layout.cells).toHaveLength(52)
    expect(layout.totalNickelMeters).toBeGreaterThan(1)
    expect(layout.spotWeldCount).toBeGreaterThan(100)
    expect(layout.widthMm).toBeGreaterThan(250)
  })

  it('hex layout is narrower along depth than square grid layout', () => {
    const hex = buildPackLayout({ ...DEFAULT_PACK, layout: 'hex' }, p42a)
    const grid = buildPackLayout({ ...DEFAULT_PACK, layout: 'grid' }, p42a)
    expect(hex.depthMm).toBeLessThan(grid.depthMm)
  })

  it('respects custom 2D disabledSlots footprint mask', () => {
    const masked = buildPackLayout({ ...DEFAULT_PACK, disabledSlots: [0, 1, 2, 3] }, p42a)
    expect(masked.cells).toHaveLength(48)
  })
})
