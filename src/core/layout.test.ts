import { describe, expect, it } from 'vitest'
import { DEFAULT_CELLS, DEFAULT_PACK } from './catalog'
import { buildPackLayout, computeFootprintPreset } from './layout'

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

  it('stacks multi-layer packs (2L / 3L) and doubles/triples cell count & height', () => {
    const oneL = buildPackLayout({ ...DEFAULT_PACK, layers: 1 }, p42a)
    const twoL = buildPackLayout({ ...DEFAULT_PACK, layers: 2 }, p42a)
    expect(twoL.cells).toHaveLength(oneL.cells.length * 2)
    expect(twoL.heightMm).toBeGreaterThan(oneL.heightMm * 1.8)
  })

  it('computes triangle and L-shape 2D presets while keeping at least 1 cell per series', () => {
    const triDisabled = computeFootprintPreset(10, 4, 1, 'triangle')
    expect(triDisabled.length).toBeGreaterThan(0)
    const triLayout = buildPackLayout({ ...DEFAULT_PACK, series: 10, parallel: 4, layers: 1, disabledSlots: triDisabled }, p42a)
    const distinctSeries = new Set(triLayout.cells.map((c) => c.seriesIndex))
    expect(distinctSeries.size).toBe(10)

    const lDisabled = computeFootprintPreset(10, 4, 2, 'l-shape')
    expect(lDisabled.length).toBe(20) // 5 series × 2 trimmed parallel × 2 layers
    expect(computeFootprintPreset(10, 4, 2, 'rect')).toEqual([])
  })
})
