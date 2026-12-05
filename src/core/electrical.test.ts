import { describe, expect, it } from 'vitest'
import { DEFAULT_CELLS, DEFAULT_PACK } from './catalog'
import { evaluatePackElectrical, recommendNickelSpec, solveTopologyFromTarget } from './electrical'
import { buildPackLayout } from './layout'

describe('electrical solver', () => {
  const p42a = DEFAULT_CELLS[0] // 3.6V, 4200mAh, 45A
  const eve32 = DEFAULT_CELLS.find((c) => c.id === 'eve-32700')! // 3.2V, 6000mAh

  it('solves 48V 16Ah e-bike pack to 13S4P with Molicel P42A', () => {
    expect(solveTopologyFromTarget(48, 16, p42a)).toEqual({ series: 13, parallel: 4 })
  })

  it('solves 12.8V 12Ah LiFePO4 pack to 4S2P with EVE 32700', () => {
    expect(solveTopologyFromTarget(12.8, 12, eve32)).toEqual({ series: 4, parallel: 2 })
  })

  it('recommends appropriate nickel strip spec based on target current', () => {
    expect(recommendNickelSpec(10)).toBe('ni-015-8')
    expect(recommendNickelSpec(20)).toBe('ni-020-10')
    expect(recommendNickelSpec(40)).toBe('ni-020-10-2x')
    expect(recommendNickelSpec(80)).toBe('ni-cu-sandwich')
  })

  it('flags nickel ampacity danger when thin strip carries high BMS current', () => {
    const pack = { ...DEFAULT_PACK, bmsAmps: 40, nickelSpecId: 'ni-015-8' as const }
    const layout = buildPackLayout(pack, p42a)
    const summary = evaluatePackElectrical(pack, p42a, layout)
    const niCheck = summary.checks.find((c) => c.id === 'nickel')
    expect(niCheck?.status).toBe('danger')
  })
})
