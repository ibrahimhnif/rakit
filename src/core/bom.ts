import { BMS_MODELS, NICKEL_SPECS } from './catalog'
import type {
  BomLineItem,
  CellSpec,
  ElectricalSummary,
  PackConfig,
  PackLayoutResult,
  QuoteEstimate,
  Seller,
} from './types'

export const formatIdr = (amount: number): string =>
  `Rp${Math.round(amount).toLocaleString('id-ID')}`

export function estimateSellerQuote(
  seller: Seller,
  pack: PackConfig,
  cell: CellSpec,
  layout: PackLayoutResult,
  electrical: ElectricalSummary,
): QuoteEstimate {
  const neededCells = layout.cells.length
  const stockEntry = seller.stock[cell.id]
  const unitPrice = stockEntry?.priceIdr ?? cell.defaultPriceIdr
  const stockQty = stockEntry?.stockQty ?? 0
  const needsNewCells = pack.service === 'new_pack' || pack.service === 'repack'
  const cellCost = needsNewCells ? neededCells * unitPrice : 0

  const nickelSpec = NICKEL_SPECS[pack.nickelSpecId]
  const nickelCost =
    pack.service === 'bms_service' || pack.service === 'qc_test'
      ? 18000
      : Math.round(layout.totalNickelMeters * nickelSpec.pricePerMeterIdr * seller.nickelPriceMultiplier)

  const bmsModel = BMS_MODELS[pack.bmsModel ?? 'jbd-smart'] ?? BMS_MODELS['jbd-smart']
  const bmsScale = pack.series >= 13 ? 1 : pack.series >= 8 ? 0.65 : 0.42
  const ampScale = pack.bmsAmps >= 80 ? 1.55 : pack.bmsAmps >= 60 ? 1.3 : pack.bmsAmps >= 40 ? 1 : 0.82
  const bmsCost =
    pack.includeBms && pack.service !== 'qc_test'
      ? Math.round((seller.bmsBasePriceIdr * bmsScale * ampScale * bmsModel.priceMultiplier) / 5000) * 5000
      : pack.service === 'qc_test'
        ? 0
        : 18000

  const holderCost =
    pack.useHolders && needsNewCells && cell.formFactor !== 'prismatic'
      ? neededCells * 2 * seller.holderPairPriceIdr
      : 0

  const svcOffer = seller.services.find((s) => s.kind === pack.service) ?? seller.services[0]
  const laborCost = (svcOffer?.baseFeeIdr ?? 60000) + neededCells * (svcOffer?.perCellFeeIdr ?? 4500)
  const accessoriesCost = pack.service === 'qc_test' ? 15000 : seller.accessoriesPackIdr

  const lines: BomLineItem[] = [
    {
      id: 'cells',
      label: needsNewCells ? `${cell.shortName} (${neededCells}×)` : 'Sel milik customer',
      detail: needsNewCells
        ? `${neededCells} pcs × ${formatIdr(unitPrice)} (stok ${stockQty})`
        : 'Memakai sel existing dari customer',
      amountIdr: cellCost,
    },
    {
      id: 'nickel',
      label: cell.formFactor === 'prismatic' ? 'Busbar Tembaga & Baut' : nickelSpec.label,
      detail: `${layout.totalNickelMeters} m · ${layout.spotWeldCount} titik las`,
      amountIdr: nickelCost,
    },
    {
      id: 'bms',
      label: pack.includeBms ? `${bmsModel.shortName} ${pack.series}S ${pack.bmsAmps}A` : 'Kabel Balance JST-XH',
      detail: pack.includeBms
        ? `${pack.series + 1} kabel balance (B−..B${pack.series})${bmsModel.smartBluetooth ? ' · Bluetooth' : ''}`
        : 'Tanpa BMS',
      amountIdr: bmsCost,
    },
    {
      id: 'holders',
      label: 'Cell Holder ABS & Fishpaper',
      detail: holderCost > 0 ? `${neededCells * 2} pcs holder + isolator` : 'Tanpa holder ABS',
      amountIdr: holderCost,
    },
    {
      id: 'labor',
      label: `Jasa ${svcOffer?.label ?? 'Rakit'} + Aksesoris`,
      detail: `${pack.connector}, PVC wrap, Kapton, kabel AWG, tes QC`,
      amountIdr: laborCost + accessoriesCost,
    },
  ]

  const totalIdr = lines.reduce((sum, l) => sum + l.amountIdr, 0)
  const pricePerWhIdr = electrical.energyWh > 0 ? Math.round(totalIdr / electrical.energyWh) : 0

  return {
    sellerId: seller.id,
    sellerName: seller.name,
    totalIdr,
    pricePerWhIdr,
    stockQty,
    neededCells,
    stockEnough: !needsNewCells || stockQty >= neededCells,
    lines,
  }
}

export function buildWhatsappQuoteUrl(args: {
  sellerWhatsapp: string
  quoteCode: string
  sellerName: string
  pack: PackConfig
  cell: CellSpec
  electrical: ElectricalSummary
  layout: PackLayoutResult
  estimatedTotalIdr: number
  customerName: string
  customerNote: string
  trackingUrl: string
}): string {
  const digits = args.sellerWhatsapp.replace(/\D/g, '')
  const lines = [
    `Halo ${args.sellerName}, saya ${args.customerName || 'customer Rakit'} ingin diskusi Quote #${args.quoteCode}:`,
    `- Layanan: ${args.pack.service === 'new_pack' ? 'Rakit Pack Baru' : args.pack.service === 'repack' ? 'Repack Baterai' : args.pack.service === 'bms_service' ? 'Servis/Ganti BMS' : 'Tes QC'}`,
    `- Konfigurasi: ${args.pack.series}S ${args.pack.parallel}P (${args.electrical.nominalVoltage}V · ${args.electrical.capacityAh}Ah · ${args.electrical.energyWh}Wh)`,
    `- Sel: ${args.cell.name} × ${args.electrical.activeCells} pcs`,
    `- Dimensi est: ${args.layout.widthMm}×${args.layout.depthMm}×${args.layout.heightMm} mm · Berat ~${args.electrical.packWeightKg} kg`,
    `- Estimasi awal: ${formatIdr(args.estimatedTotalIdr)}`,
    args.customerNote ? `- Catatan: ${args.customerNote}` : '',
    `Link detail & input nilai fix: ${args.trackingUrl}`,
  ].filter(Boolean)
  return `https://wa.me/${digits}?text=${encodeURIComponent(lines.join('\n'))}`
}

export function exportBomCsv(estimate: QuoteEstimate, pack: PackConfig, electrical: ElectricalSummary): string {
  const rows = [
    ['Item', 'Detail', 'Estimasi (IDR)'],
    ...estimate.lines.map((l) => [l.label, l.detail, String(l.amountIdr)]),
    ['TOTAL ESTIMASI', `${pack.series}S${pack.parallel}P · ${electrical.nominalVoltage}V · ${electrical.energyWh}Wh`, String(estimate.totalIdr)],
  ]
  return rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')).join('\n')
}

export function exportWiringSvg(pack: PackConfig, cell: CellSpec, layout: PackLayoutResult): string {
  const pad = 44
  const scale = 2.6
  const w = Math.max(320, Math.round(layout.widthMm * scale + pad * 2))
  const h = Math.max(220, Math.round(layout.depthMm * scale + pad * 2))
  const cx = w / 2
  const cy = h / 2
  const r = (cell.diameterMm / 2) * scale

  const topCells = layout.cells.filter((c) => c.layerIndex === 0)
  const topSegs = layout.nickelSegments.filter((s) => s.side === 'top')
  const botSegs = layout.nickelSegments.filter((s) => s.side === 'bottom')

  const drawSeg = (s: PackLayoutResult['nickelSegments'][number], color: string, dash: string) =>
    `<line x1="${(cx + s.x1 * scale).toFixed(1)}" y1="${(cy + s.z1 * scale).toFixed(1)}" x2="${(cx + s.x2 * scale).toFixed(1)}" y2="${(cy + s.z2 * scale).toFixed(1)}" stroke="${color}" stroke-width="7" stroke-linecap="round" ${dash}/>`

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <rect width="100%" height="100%" fill="#f6e59b"/>
  <text x="16" y="24" font-family="monospace" font-size="13" font-weight="700" fill="#26337c">LIOSRAKIT WIRING MAP · ${pack.series}S${pack.parallel}P ${cell.shortName} (Biru=Top, Merah Putus=Bottom)</text>
  ${botSegs.map((s) => drawSeg(s, '#c3261c', 'stroke-dasharray="6 4" opacity="0.65"')).join('\n  ')}
  ${topCells
    .map(
      (c) =>
        `<circle cx="${(cx + c.x * scale).toFixed(1)}" cy="${(cy + c.z * scale).toFixed(1)}" r="${(r * 0.88).toFixed(1)}" fill="${c.flipped ? '#26337c' : '#ffffff'}" stroke="#26337c" stroke-width="2"/>
  <text x="${(cx + c.x * scale).toFixed(1)}" y="${(cy + c.z * scale + 4).toFixed(1)}" text-anchor="middle" font-family="monospace" font-size="11" font-weight="700" fill="${c.flipped ? '#f6e59b' : '#26337c'}">${c.flipped ? '−' : '+'}${c.seriesIndex + 1}</text>`,
    )
    .join('\n  ')}
  ${topSegs.map((s) => drawSeg(s, '#26337c', 'opacity="0.72"')).join('\n  ')}
</svg>`
}
