import { describe, expect, it } from 'vitest'
import { buildWhatsappQuoteUrl, estimateSellerQuote, exportBomCsv, exportWiringSvg } from './bom'
import { DEFAULT_CELLS, DEFAULT_PACK, DEFAULT_SELLERS } from './catalog'
import { evaluatePackElectrical } from './electrical'
import { buildPackLayout } from './layout'

describe('BOM & marketplace quote estimator', () => {
  const cell = DEFAULT_CELLS[0]
  const layout = buildPackLayout(DEFAULT_PACK, cell)
  const electrical = evaluatePackElectrical(DEFAULT_PACK, cell, layout)

  it('detects stock sufficiency across different sellers', () => {
    const voltcraft = estimateSellerQuote(DEFAULT_SELLERS[0], DEFAULT_PACK, cell, layout, electrical)
    const dayarakit = estimateSellerQuote(DEFAULT_SELLERS[1], DEFAULT_PACK, cell, layout, electrical)
    expect(voltcraft.stockEnough).toBe(true) // 140 >= 52
    expect(dayarakit.stockEnough).toBe(false) // 36 < 52
    expect(voltcraft.totalIdr).toBeGreaterThan(2_000_000)
  })

  it('zeroes out cell purchase cost for BMS-only service', () => {
    const bmsOnlyPack = { ...DEFAULT_PACK, service: 'bms_service' as const }
    const est = estimateSellerQuote(DEFAULT_SELLERS[0], bmsOnlyPack, cell, layout, electrical)
    expect(est.lines.find((l) => l.id === 'cells')?.amountIdr).toBe(0)
    expect(est.stockEnough).toBe(true)
  })

  it('builds pre-filled WhatsApp quote link, BOM CSV, and wiring SVG', () => {
    const est = estimateSellerQuote(DEFAULT_SELLERS[0], DEFAULT_PACK, cell, layout, electrical)
    const wa = buildWhatsappQuoteUrl({
      sellerWhatsapp: DEFAULT_SELLERS[0].whatsapp,
      quoteCode: 'RK-4821',
      sellerName: DEFAULT_SELLERS[0].name,
      pack: DEFAULT_PACK,
      cell,
      electrical,
      layout,
      estimatedTotalIdr: est.totalIdr,
      customerName: 'Budi',
      customerNote: 'Tes IR rata',
      trackingUrl: 'https://rakit.liostech.id/?quote=RK-4821',
    })
    expect(wa).toContain('https://wa.me/6281224004821?text=')
    expect(wa).toContain('RK-4821')
    expect(exportBomCsv(est, DEFAULT_PACK, electrical)).toContain('TOTAL ESTIMASI')
    expect(exportWiringSvg(DEFAULT_PACK, cell, layout)).toContain('<svg')
  })
})
