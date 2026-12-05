import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { buildWhatsappQuoteUrl, estimateSellerQuote, exportBomCsv, exportWiringSvg, formatIdr } from '../core/bom'
import { BMS_MODELS, NICKEL_SPECS } from '../core/catalog'
import { estimateEnclosureSpec, generateEnclosureStl } from '../core/enclosure'
import { computeFootprintPreset, type FootprintPreset } from '../core/layout'
import type {
  BmsModelId,
  BmsMount,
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

const PackViewport3D = lazy(() =>
  import('../scene/PackViewport3D').then((m) => ({ default: m.PackViewport3D })),
)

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
  const [fullscreen3d, setFullscreen3d] = useState(false)
  const [cityFilter, setCityFilter] = useState<string>('ALL')
  const [onlyReadyStock, setOnlyReadyStock] = useState(false)
  const [exportingGlb, setExportingGlb] = useState(false)
  const exportGlbRef = useRef<(() => Promise<Blob>) | null>(null)

  useEffect(() => {
    if (!fullscreen3d) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen3d(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullscreen3d])

  const activeEstimate = estimateSellerQuote(selectedSeller, pack, cell, layout, electrical)
  const enclosureSpec = useMemo(() => estimateEnclosureSpec(layout), [layout])
  const allEstimates = sellers.map((s) => ({
    seller: s,
    est: estimateSellerQuote(s, pack, cell, layout, electrical),
  }))
  const cities = useMemo(
    () => Array.from(new Set(sellers.map((s) => s.city).filter(Boolean))).sort(),
    [sellers],
  )
  const filteredEstimates = useMemo(
    () =>
      allEstimates.filter(({ seller, est }) => {
        if (cityFilter !== 'ALL' && seller.city !== cityFilter) return false
        if (onlyReadyStock && !est.stockEnough) return false
        return true
      }),
    [allEstimates, cityFilter, onlyReadyStock],
  )

  const toggleSlot = (slotInLayer: number) => {
    const set = new Set(pack.disabledSlots)
    const perLayer = pack.series * pack.parallel
    const turningOff = !set.has(slotInLayer)
    for (let li = 0; li < Math.max(1, pack.layers); li++) {
      const idx = li * perLayer + slotInLayer
      if (turningOff) set.add(idx)
      else set.delete(idx)
    }
    onUpdatePack({ disabledSlots: [...set] })
  }

  const applyPreset = (preset: FootprintPreset) => {
    const disabled = computeFootprintPreset(pack.series, pack.parallel, pack.layers, preset)
    onUpdatePack({ disabledSlots: disabled })
  }

  const handleExportStl = () => {
    const { stlBytes, spec } = generateEnclosureStl(layout)
    const blob = new Blob([stlBytes as BlobPart], { type: 'model/stl' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `casing-rakit-${pack.series}s${pack.parallel}p-${Math.round(spec.outerWidthMm)}x${Math.round(spec.outerDepthMm)}x${Math.round(spec.outerHeightMm)}mm.stl`
    a.click()
    URL.revokeObjectURL(url)
    onToast(
      `Casing 3D (.STL) ${spec.outerWidthMm}×${spec.outerDepthMm}×${spec.outerHeightMm} mm (~${spec.estimatedWeightGramsPetg}g ${spec.recommendedFilament}) diunduh — siap unggah ke print.liostech.id!`,
    )
  }

  const handleOpenLiosPrint = () => {
    const summary = `Casing baterai ${pack.series}S${pack.parallel}P (${cell.shortName}): luar ${enclosureSpec.outerWidthMm}×${enclosureSpec.outerDepthMm}×${enclosureSpec.outerHeightMm} mm, dinding ${enclosureSpec.wallMm} mm, estimasi ~${enclosureSpec.estimatedWeightGramsPetg}g ${enclosureSpec.recommendedFilament}`
    void navigator.clipboard?.writeText(summary)
    onToast('Spek casing disalin — unduh file .STL lalu unggah di LiosPrint!')
    window.open(
      `https://print.liostech.id/?from=rakit&material=${enclosureSpec.recommendedFilament}&grams=${enclosureSpec.estimatedWeightGramsPetg}`,
      '_blank',
      'noopener,noreferrer',
    )
  }

  const handleExportGlb = async () => {
    const fn = exportGlbRef.current
    if (!fn) {
      onToast('Scene 3D sedang dimuat, coba sebentar lagi.')
      return
    }
    setExportingGlb(true)
    try {
      const blob = await fn()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `rakit-pack-${pack.series}s${pack.parallel}p-${pack.layers}L.glb`
      a.click()
      URL.revokeObjectURL(url)
      onToast('Model 3D (.GLB) diunduh — siap dibuka di Blender atau print.liostech.id.')
    } catch (err) {
      onToast(`Gagal ekspor GLB: ${String(err)}`)
    } finally {
      setExportingGlb(false)
    }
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
      trackingUrl: `${window.location.origin}/pesanan/${encodeURIComponent(code)}`,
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
              {!fullscreen3d && (
                <Suspense
                  fallback={
                    <div className="gl-canvas-mount" style={{ display: 'grid', placeItems: 'center', color: '#E8E3D2', fontSize: 12 }}>
                      Memuat Studio 3D PBR…
                    </div>
                  }
                >
                  <PackViewport3D pack={pack} cell={cell} layout={layout} view={view} exportRef={exportGlbRef} />
                </Suspense>
              )}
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
                    PVC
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
                  <button type="button" className="sbtn" onClick={() => setFullscreen3d(true)} title="Preview 3D layar penuh">
                    ⤢ Full
                  </button>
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
                <div className="sec-h" style={{ marginBottom: 4 }}>
                  <span>Editor Bentuk 2D (Klik sel untuk aktif/nonaktif)</span>
                  <div className="btn-row">
                    <button type="button" className="btn sm ghost" onClick={() => applyPreset('rect')}>
                      Persegi
                    </button>
                    <button type="button" className="btn sm ghost" onClick={() => applyPreset('triangle')}>
                      Segitiga E-Bike
                    </button>
                    <button type="button" className="btn sm ghost" onClick={() => applyPreset('l-shape')}>
                      Bentuk L
                    </button>
                  </div>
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

          {/* Export shortcuts & LiosPrint 3D Casing Bridge */}
          <div className="btn-row" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn sm ghost"
              disabled={exportingGlb}
              onClick={() => void handleExportGlb()}
            >
              {exportingGlb ? 'Menyiapkan GLB…' : 'Unduh Pack 3D (.GLB)'}
            </button>
            <button type="button" className="btn sm ghost" onClick={handleExportStl}>
              Unduh Casing (.STL)
            </button>
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => {
                downloadText(`rakit-wiring-${pack.series}s${pack.parallel}p.svg`, exportWiringSvg(pack, cell, layout), 'image/svg+xml')
                onToast('Diagram wiring SVG diunduh.')
              }}
            >
              Wiring (SVG)
            </button>
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => {
                downloadText(`rakit-bom-${pack.series}s${pack.parallel}p.csv`, exportBomCsv(activeEstimate, pack, electrical), 'text/csv')
                onToast('Rincian BOM CSV diunduh.')
              }}
            >
              BOM (CSV)
            </button>
          </div>

          <div
            className="ledger"
            style={{
              marginTop: 8,
              padding: '8px 10px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <div className="typed" style={{ fontSize: 11.5 }}>
              <strong>Butuh Casing 3D Print?</strong> Box luar {enclosureSpec.outerWidthMm}×{enclosureSpec.outerDepthMm}×
              {enclosureSpec.outerHeightMm} mm (~{enclosureSpec.estimatedWeightGramsPetg}g {enclosureSpec.recommendedFilament})
            </div>
            <button type="button" className="btn sm" onClick={handleOpenLiosPrint}>
              Cetak di LiosPrint ↗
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

            <div className="sl-row" style={{ marginBottom: 8 }}>
              <div className="sl-top">
                <span>Susunan Bertingkat (Layers)</span>
                <strong>{pack.layers} Tingkat · Tinggi {layout.heightMm} mm</strong>
              </div>
              <div className="seg cols-3">
                {([1, 2, 3] as const).map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    className={pack.layers === lv ? 'active' : ''}
                    onClick={() => onUpdatePack({ layers: lv, disabledSlots: [] })}
                  >
                    {lv} Layer{lv > 1 ? ' (Bertingkat)' : ''}
                  </button>
                ))}
              </div>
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

            {pack.includeBms && (
              <div style={{ marginTop: 9, display: 'flex', flexDirection: 'column', gap: 7 }}>
                <div className="field-grid">
                  <select
                    className="nota-select"
                    aria-label="Model BMS"
                    value={pack.bmsModel ?? 'jbd-smart'}
                    onChange={(e) => onUpdatePack({ bmsModel: e.target.value as BmsModelId })}
                  >
                    {Object.values(BMS_MODELS).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <div className="seg cols-3" role="group" aria-label="Posisi pasang BMS">
                    {(
                      [
                        ['front', 'Depan'],
                        ['top', 'Atas'],
                        ['side', 'Samping'],
                      ] as [BmsMount, string][]
                    ).map(([m, lbl]) => (
                      <button
                        key={m}
                        type="button"
                        className={(pack.bmsMount ?? 'front') === m ? 'active' : ''}
                        onClick={() => onUpdatePack({ bmsMount: m })}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="sl-row" style={{ marginBottom: 0 }}>
                  <div className="sl-top">
                    <span>Rating Arus BMS ({pack.series + 1} kabel balance)</span>
                    <strong>{pack.bmsAmps}A kontinu</strong>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={120}
                    step={5}
                    value={pack.bmsAmps}
                    onChange={(e) => onUpdatePack({ bmsAmps: Number(e.target.value) })}
                  />
                </div>
              </div>
            )}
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
        <div className="sec-h" style={{ border: 0, margin: 0, padding: 0, flexWrap: 'wrap', gap: 8 }}>
          <span>Lampiran · Pilih Bengkel / Seller Ready Stock</span>
          <div className="btn-row" style={{ alignItems: 'center' }}>
            <select
              className="nota-select"
              aria-label="Filter kota bengkel"
              style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
            >
              <option value="ALL">Semua Kota ({sellers.length})</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={`btn sm ${onlyReadyStock ? '' : 'ghost'}`}
              onClick={() => setOnlyReadyStock((v) => !v)}
            >
              {onlyReadyStock ? '✓ Stok Cukup Saja' : 'Hanya Stok Cukup'}
            </button>
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => {
                const url = `${window.location.origin}/bengkel/${encodeURIComponent(selectedSeller.slug)}`
                void navigator.clipboard?.writeText(url)
                onToast(`Link bengkel ${selectedSeller.name} (${url}) disalin.`)
              }}
            >
              Salin Link Bengkel
            </button>
          </div>
        </div>
        <div className="typed" style={{ fontSize: 11.5, opacity: 0.78 }}>
          Menampilkan {filteredEstimates.length} bengkel · {allEstimates.filter((x) => x.est.stockEnough).length} dari{' '}
          {allEstimates.length} bengkel stok cukup untuk {electrical.activeCells} sel {cell.shortName}
        </div>
        {filteredEstimates.length === 0 ? (
          <div className="ledger typed" style={{ fontSize: 12 }}>
            Tidak ada bengkel yang cocok dengan filter kota / stok saat ini. Coba pilih &ldquo;Semua Kota&rdquo; atau matikan filter stok.
          </div>
        ) : (
          <div className="bengkel-grid">
            {filteredEstimates.map(({ seller, est }) => (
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
        )}
      </div>

      {/* Fullscreen 3D Modal Dialog */}
      {fullscreen3d && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Preview 3D Rakit Layar Penuh"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFullscreen3d(false)
          }}
        >
          <div className="modal-card">
            <div className="modal-head">
              <div>
                <span className="form-f" style={{ fontSize: 13, fontWeight: 800, opacity: 0.78, letterSpacing: '0.06em' }}>
                  PREVIEW 3D LAYAR PENUH · {pack.series}S{pack.parallel}P {cell.shortName.toUpperCase()}
                </span>
                <div className="typed" style={{ fontSize: 12 }}>
                  {electrical.nominalVoltage}V · {electrical.capacityAh}Ah · {electrical.energyWh}Wh · BMS{' '}
                  {pack.includeBms ? `${BMS_MODELS[pack.bmsModel ?? 'jbd-smart']?.shortName} ${pack.bmsAmps}A (${pack.series + 1} kabel)` : 'Tanpa BMS'}
                </div>
              </div>
              <div className="btn-row">
                {pack.includeBms && (
                  <select
                    className="nota-select"
                    style={{ width: 'auto', padding: '4px 8px' }}
                    value={pack.bmsModel ?? 'jbd-smart'}
                    onChange={(e) => onUpdatePack({ bmsModel: e.target.value as BmsModelId })}
                  >
                    {Object.values(BMS_MODELS).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.shortName}
                      </option>
                    ))}
                  </select>
                )}
                <button type="button" className="btn sm" onClick={() => setFullscreen3d(false)}>
                  ✕ Tutup
                </button>
              </div>
            </div>

            <div className="modal-stage">
              <Suspense
                fallback={
                  <div className="gl-canvas-mount" style={{ display: 'grid', placeItems: 'center', color: '#E8E3D2', fontSize: 12 }}>
                    Memuat Studio 3D PBR…
                  </div>
                }
              >
                <PackViewport3D pack={pack} cell={cell} layout={layout} view={view} exportRef={exportGlbRef} />
              </Suspense>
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
            </div>

            <div className="sl-row" style={{ marginTop: 10, marginBottom: 0 }}>
              <div className="sl-top">
                <span>Exploded View ({Math.round(view.exploded * 100)}%)</span>
                <span>
                  {layout.widthMm}×{layout.depthMm}×{layout.heightMm} mm · ~{electrical.packWeightKg} kg · {layout.totalNickelMeters} m nikel
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(view.exploded * 100)}
                onChange={(e) => onUpdateView({ exploded: Number(e.target.value) / 100 })}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
