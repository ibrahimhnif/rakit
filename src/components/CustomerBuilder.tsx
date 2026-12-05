import { useState } from 'react'
import { buildWhatsappQuoteUrl, estimateSellerQuote, exportBomCsv, exportWiringSvg, formatIdr } from '../core/bom'
import { NICKEL_SPECS } from '../core/catalog'
import type {
  CellSpec,
  ConnectorKind,
  ElectricalSummary,
  NickelSpecId,
  PackConfig,
  PackLayoutResult,
  Seller,
  ServiceKind,
  ViewState,
} from '../core/types'
import { PackViewport3D } from '../scene/PackViewport3D'

interface Props {
  cells: CellSpec[]
  sellers: Seller[]
  selectedSeller: Seller
  pack: PackConfig
  cell: CellSpec
  layout: PackLayoutResult
  electrical: ElectricalSummary
  view: ViewState
  onUpdatePack: (patch: Partial<PackConfig>) => void
  onUpdateView: (patch: Partial<ViewState>) => void
  onSelectSeller: (sellerId: string) => void
  onSubmitQuote: (customer: { name: string; whatsapp: string; note: string }) => string
  onOpenMcp: () => void
  onToast: (msg: string) => void
}

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function CustomerBuilder({
  cells,
  sellers,
  selectedSeller,
  pack,
  cell,
  layout,
  electrical,
  view,
  onUpdatePack,
  onUpdateView,
  onSelectSeller,
  onSubmitQuote,
  onOpenMcp,
  onToast,
}: Props) {
  const [customerName, setCustomerName] = useState('')
  const [customerWa, setCustomerWa] = useState('')
  const [customerNote, setCustomerNote] = useState('')
  const [showOrderFields, setShowOrderFields] = useState(false)

  const activeEstimate = estimateSellerQuote(selectedSeller, pack, cell, layout, electrical)
  const allEstimates = sellers.map((s) => ({
    seller: s,
    est: estimateSellerQuote(s, pack, cell, layout, electrical),
  }))

  const toggleSlot = (idx: number) => {
    const set = new Set(pack.disabledSlots)
    if (set.has(idx)) set.delete(idx)
    else set.add(idx)
    onUpdatePack({ disabledSlots: [...set] })
  }

  const handleSubmitQuote = () => {
    if (!showOrderFields) {
      setShowOrderFields(true)
      return
    }
    const code = onSubmitQuote({
      name: customerName.trim() || 'Penghobi Rakit',
      whatsapp: customerWa.trim() || '081200000000',
      note: customerNote.trim(),
    })
    const waUrl = buildWhatsappQuoteUrl({
      sellerWhatsapp: selectedSeller.whatsapp,
      quoteCode: code,
      sellerName: selectedSeller.name,
      pack,
      cell,
      electrical,
      layout,
      estimatedTotalIdr: activeEstimate.totalIdr,
      customerName: customerName.trim() || 'Customer Rakit',
      customerNote: customerNote.trim(),
      trackingUrl: `${window.location.origin}/?quote=${code}`,
    })
    onToast(`Quote #${code} dibuat — siap nego di WhatsApp & tunggu nilai fix seller.`)
    if (customerWa.trim()) {
      window.open(waUrl, '_blank', 'noopener,noreferrer')
    }
  }

  return (
    <div>
      <div className="builder-grid">
        {/* Left: Stapled 3D PBR Lampiran */}
        <div>
          <figure className="lampiran">
            <div className="stage-box">
              <PackViewport3D pack={pack} cell={cell} layout={layout} view={view} />
              <div className="stage-ctrl-top">
                <div className="sgrp">
                  <button
                    type="button"
                    className={`sbtn ${view.exploded === 0 ? 'active' : ''}`}
                    onClick={() => onUpdateView({ exploded: 0 })}
                  >
                    Assembled
                  </button>
                  <button
                    type="button"
                    className={`sbtn ${view.exploded > 0.1 ? 'active' : ''}`}
                    onClick={() => onUpdateView({ exploded: view.exploded > 0.1 ? 0 : 0.85 })}
                  >
                    Exploded
                  </button>
                  <button
                    type="button"
                    className={`sbtn ${view.showWrap ? 'active' : ''}`}
                    onClick={() => onUpdateView({ showWrap: !view.showWrap })}
                  >
                    PVC Wrap
                  </button>
                  <button
                    type="button"
                    className={`sbtn ${view.show2DMap ? 'active' : ''}`}
                    onClick={() => onUpdateView({ show2DMap: !view.show2DMap })}
                  >
                    2D Map
                  </button>
                </div>
                <div className="sgrp">
                  {(['iso', 'top', 'bms'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`sbtn ${view.cameraPreset === preset ? 'active' : ''}`}
                      onClick={() => onUpdateView({ cameraPreset: preset })}
                    >
                      {preset.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
              <div className="stage-ctrl-bot">
                <span className="hud-tag">
                  {pack.series}S{pack.parallel}P · {electrical.nominalVoltage}V · {electrical.energyWh}Wh ·{' '}
                  {layout.totalNickelMeters}m Ni
                </span>
                <button type="button" className="btn sm red" onClick={onOpenMcp}>
                  ✦ Tanya AI / MCP
                </button>
              </div>
            </div>

            <figcaption className="lamp-cap">
              <span>
                Lampiran 3D · {layout.widthMm}×{layout.depthMm}×{layout.heightMm} mm · ~{electrical.packWeightKg} kg
              </span>
              <span className="accent">
                {electrical.activeCells}× {cell.shortName}
              </span>
            </figcaption>

            {/* Build guide step bar + exploded slider */}
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="sl-top">
                <span>Exploded View ({Math.round(view.exploded * 100)}%)</span>
                <span>Panduan Rakit: {view.buildStep ? `Langkah ${view.buildStep}/6` : 'Lengkap'}</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(view.exploded * 100)}
                onChange={(e) => onUpdateView({ exploded: Number(e.target.value) / 100 })}
              />
              <div className="btn-row">
                <button
                  type="button"
                  className={`btn sm ${view.buildStep === null ? '' : 'ghost'}`}
                  onClick={() => onUpdateView({ buildStep: null })}
                >
                  Semua
                </button>
                {[
                  [1, '1. Sel'],
                  [2, '2. Fishpaper'],
                  [3, '3. Nikel Bawah'],
                  [4, '4. Nikel Atas'],
                  [5, '5. BMS'],
                  [6, '6. Wrap'],
                ].map(([st, label]) => (
                  <button
                    key={st}
                    type="button"
                    className={`btn sm ${view.buildStep === st ? '' : 'ghost'}`}
                    onClick={() => onUpdateView({ buildStep: Number(st) })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* 2D Custom Footprint Editor */}
            {view.show2DMap && (
              <div className="map-2d-panel">
                <div className="sec-h" style={{ marginBottom: 2 }}>
                  <span>Editor Bentuk 2D (Klik sel untuk aktif/nonaktif)</span>
                  <button
                    type="button"
                    className="btn sm ghost"
                    onClick={() => onUpdatePack({ disabledSlots: [] })}
                  >
                    Reset
                  </button>
                </div>
                {Array.from({ length: pack.parallel }, (_, pi) => (
                  <div key={pi} className={`hex-row ${pack.layout === 'hex' && pi % 2 === 1 ? 'odd' : ''}`}>
                    {Array.from({ length: pack.series }, (_, si) => {
                      const idx = si * pack.parallel + pi
                      const off = pack.disabledSlots.includes(idx)
                      const isPos = si % 2 === 0
                      return (
                        <button
                          key={si}
                          type="button"
                          className={`slot-dot ${isPos ? 'pos' : ''} ${off ? 'off' : ''}`}
                          onClick={() => toggleSlot(idx)}
                          title={`Seri ${si + 1}, Paralel ${pi + 1}`}
                        >
                          {isPos ? '+' : '−'}
                        </button>
                      )
                    })}
                  </div>
                ))}
              </div>
            )}
          </figure>

          {/* Export shortcuts */}
          <div className="btn-row" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => {
                downloadText(`rakit-wiring-${pack.series}s${pack.parallel}p.svg`, exportWiringSvg(pack, cell, layout), 'image/svg+xml')
                onToast('Diagram wiring SVG diunduh.')
              }}
            >
              Unduh Diagram Wiring (SVG)
            </button>
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => {
                downloadText(`rakit-bom-${pack.series}s${pack.parallel}p.csv`, exportBomCsv(activeEstimate, pack, electrical), 'text/csv')
                onToast('Rincian BOM CSV diunduh.')
              }}
            >
              Unduh BOM (CSV)
            </button>
          </div>
        </div>

        {/* Right: Nota Config & Quote Form */}
        <div className="col-stack">
          <div>
            <div className="sec-h">
              <span>Layanan Bengkel</span>
              <span>{selectedSeller.name}</span>
            </div>
            <div className="seg cols-4">
              {(
                [
                  ['new_pack', 'Rakit Baru'],
                  ['repack', 'Repack'],
                  ['bms_service', 'Servis BMS'],
                  ['qc_test', 'Tes QC'],
                ] as [ServiceKind, string][]
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  className={pack.service === kind ? 'active' : ''}
                  onClick={() => onUpdatePack({ service: kind })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="sec-h">
              <span>Target Volt, Kapasitas &amp; Sel</span>
              <span className="typed">{electrical.activeCells} sel</span>
            </div>
            <div className="sl-row">
              <div className="sl-top">
                <span>Voltase (Series)</span>
                <strong>
                  {pack.series}S · {electrical.nominalVoltage}V (full {electrical.fullVoltage}V)
                </strong>
              </div>
              <input
                type="range"
                min={3}
                max={20}
                value={pack.series}
                onChange={(e) => onUpdatePack({ series: Number(e.target.value), disabledSlots: [] })}
              />
            </div>
            <div className="sl-row">
              <div className="sl-top">
                <span>Kapasitas (Parallel)</span>
                <strong>
                  {pack.parallel}P · {electrical.capacityAh}Ah · {electrical.energyWh}Wh
                </strong>
              </div>
              <input
                type="range"
                min={1}
                max={8}
                value={pack.parallel}
                onChange={(e) => onUpdatePack({ parallel: Number(e.target.value), disabledSlots: [] })}
              />
            </div>

            <select
              className="nota-select"
              value={pack.cellId}
              onChange={(e) => onUpdatePack({ cellId: e.target.value, disabledSlots: [] })}
            >
              {cells.map((c) => {
                const st = selectedSeller.stock[c.id]
                const qty = st?.stockQty ?? 0
                const pr = st?.priceIdr ?? c.defaultPriceIdr
                return (
                  <option key={c.id} value={c.id}>
                    {c.name} · {formatIdr(pr)} (stok {qty})
                  </option>
                )
              })}
            </select>
          </div>

          <div>
            <div className="sec-h">
              <span>Susunan, Nikel &amp; BMS</span>
              <span>{pack.connector}</span>
            </div>
            <div className="field-grid" style={{ marginBottom: 8 }}>
              <div className="seg cols-2">
                <button
                  type="button"
                  className={pack.layout === 'hex' ? 'active' : ''}
                  onClick={() => onUpdatePack({ layout: 'hex' })}
                >
                  Hex Padat
                </button>
                <button
                  type="button"
                  className={pack.layout === 'grid' ? 'active' : ''}
                  onClick={() => onUpdatePack({ layout: 'grid' })}
                >
                  Grid Lurus
                </button>
              </div>
              <div className="seg cols-2">
                <button
                  type="button"
                  className={pack.useHolders ? 'active' : ''}
                  onClick={() => onUpdatePack({ useHolders: !pack.useHolders })}
                >
                  Holder ABS
                </button>
                <button
                  type="button"
                  className={pack.includeBms ? 'active' : ''}
                  onClick={() => onUpdatePack({ includeBms: !pack.includeBms })}
                >
                  Pakai BMS
                </button>
              </div>
            </div>
            <div className="field-grid">
              <select
                className="nota-select"
                value={pack.nickelSpecId}
                onChange={(e) => onUpdatePack({ nickelSpecId: e.target.value as NickelSpecId })}
              >
                {Object.values(NICKEL_SPECS).map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </select>
              <select
                className="nota-select"
                value={pack.connector}
                onChange={(e) => onUpdatePack({ connector: e.target.value as ConnectorKind })}
              >
                {(['XT60', 'XT90', 'Anderson50', 'DC5521'] as ConnectorKind[]).map((c) => (
                  <option key={c} value={c}>
                    Konektor {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Safety Checks */}
          <div className="check-strip">
            {electrical.checks.map((chk) => (
              <div key={chk.id} className="check-row" title={chk.detail}>
                <span>{chk.label}</span>
                <span className={`mini-stamp ${chk.status === 'ok' ? '' : chk.status}`}>{chk.reading}</span>
              </div>
            ))}
          </div>

          {/* Ledger Estimate */}
          <div className="ledger">
            <div className="ledger-top">
              <span>Estimasi Awal</span>
              <strong>{formatIdr(activeEstimate.totalIdr)}</strong>
            </div>
            {activeEstimate.lines.map((line) => (
              <div key={line.id} className="ledger-row">
                <div>
                  <span>{line.label}</span>
                  <small>{line.detail}</small>
                </div>
                <strong>{formatIdr(line.amountIdr)}</strong>
              </div>
            ))}
          </div>

          {showOrderFields && (
            <div className="ledger" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="field-grid">
                <div>
                  <label className="field-lbl">Nama kamu</label>
                  <input
                    className="nota-input"
                    placeholder="Budi Santoso"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-lbl">No. WhatsApp</label>
                  <input
                    className="nota-input"
                    placeholder="0812 3456 7890"
                    value={customerWa}
                    onChange={(e) => setCustomerWa(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="field-lbl">Catatan untuk bengkel (ukuran box / request tes)</label>
                <textarea
                  className="nota-textarea"
                  placeholder="Mis. buat box e-bike 320×110×85 mm, minta foto tes IR & video voltase"
                  value={customerNote}
                  onChange={(e) => setCustomerNote(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="hand-note">
            Estimasi dulu — detail fisik &amp; ongkir dibahas via WA, lalu seller kirim nilai fix buat dibayar lewat Rakit.
          </div>

          <button type="button" className="btn full" onClick={handleSubmitQuote}>
            {showOrderFields ? 'Kirim Quote & Buka WhatsApp Seller →' : 'Ajukan Quote & Nego via WhatsApp →'}
          </button>
        </div>
      </div>

      {/* Lampiran Bengkel Ready Stock inside same Nota paper */}
      <div className="bengkel-sec">
        <div className="sec-h" style={{ border: 0, margin: 0, padding: 0 }}>
          <span>Lampiran · Pilih Bengkel / Seller Ready Stock</span>
          <span className="typed" style={{ fontSize: 12, textTransform: 'none', letterSpacing: 0 }}>
            {allEstimates.filter((x) => x.est.stockEnough).length} dari {allEstimates.length} bengkel stok cukup
          </span>
        </div>
        <div className="bengkel-grid">
          {allEstimates.map(({ seller, est }) => (
            <button
              key={seller.id}
              type="button"
              className={`bcard ${seller.id === selectedSeller.id ? 'active' : ''}`}
              onClick={() => onSelectSeller(seller.id)}
            >
              <div className="bcard-top">
                <span className="bcard-name">{seller.name}</span>
                <span className="bcard-price">{formatIdr(est.totalIdr)}</span>
              </div>
              <div className="bcard-sub">
                {seller.city} · ★ {seller.rating} ({seller.completedPacks} pack)
              </div>
              <div className="bcard-sub">{seller.stock[cell.id]?.batchNote || seller.warranty}</div>
              <div className="bcard-foot">
                <span>{seller.leadTime}</span>
                <span className={`mini-stamp ${est.stockEnough ? '' : 'danger'}`}>
                  {est.stockEnough ? `READY ${est.stockQty}` : `KURANG ${est.stockQty}/${est.neededCells}`}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
