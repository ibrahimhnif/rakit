import { describe, expect, it } from 'vitest'
import { estimateEnclosureSpec, generateEnclosureStl } from './enclosure'

describe('LiosPrint parametric battery enclosure (.STL) generator', () => {
  it('computes outer dimensions with clearance and PETG/ABS weight estimate', () => {
    const spec = estimateEnclosureSpec({ widthMm: 280, depthMm: 100, heightMm: 75 })
    expect(spec.innerWidthMm).toBe(286)
    expect(spec.outerWidthMm).toBeCloseTo(290.8, 1)
    expect(spec.estimatedWeightGramsPetg).toBeGreaterThan(50)
    expect(spec.recommendedFilament).toBe('PETG')
  })

  it('generates a valid 60-triangle binary STL (5 hollow enclosure walls)', () => {
    const { stlBytes } = generateEnclosureStl({ widthMm: 140, depthMm: 80, heightMm: 70 })
    const view = new DataView(stlBytes.buffer, stlBytes.byteOffset, stlBytes.byteLength)
    const triCount = view.getUint32(80, true)
    expect(triCount).toBe(60)
    expect(stlBytes.byteLength).toBe(84 + 60 * 50)
    const header = new TextDecoder().decode(stlBytes.subarray(0, 20))
    expect(header).toContain('LiosRakit Enclosure')
  })
})
