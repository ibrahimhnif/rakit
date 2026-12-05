import { useState } from 'react'
import { formatIdr } from '../core/bom'
import type { CellSpec, QuoteRecord, Seller, ServiceKind } from '../core/types'

interface Props {
  sellers: Seller[]
  cells: CellSpec[]
  quotes: QuoteRecord[]
  onUpdateStock: (sellerId: string, cellId: string, stockQty: number, priceIdr: number) => void
  onUpdateSellerMeta: (sellerId: string, patch: { leadTime?: string; perCellFeeIdr?: number; serviceKind?: ServiceKind }) => void
  onAddCustomCell: (cell: CellSpec, stockQty: number, sellerId: string) => void
  onRegisterSeller: (payload: { name: string; city: string; whatsapp: string; leadTime: string; perCellFeeIdr: number }) => string
  onSendFixPrice: (code: string, fixAmountIdr: number, shippingIdr: number, dealNote: string) => void
  onUpdateQuoteProgress: (
    code: string,
    patch: { status: QuoteRecord['status']; trackingNumber?: string; qcProofUrl?: string; qcNote?: string },
  ) => void
}

export function SellerDashboard({
  sellers,
  cells,
  quotes,
  onUpdateStock,
  onUpdateSellerMeta,
  onAddCustomCell,
  onRegisterSeller,
  onSendFixPrice,
  onUpdateQuoteProgress,
}: Props) {
  const [sellerId, setSellerId] = useState(sellers[0]?.id ?? '')
  const seller = sellers.find((s) => s.id === sellerId) ?? sellers[0]
  const sellerQuotes = quotes.filter((q) => q.sellerId === seller.id)
  const [selectedQuoteCode, setSelectedQuoteCode] = useState<string>(sellerQuotes[0]?.code ?? quotes[0]?.code ?? '')
  const targetQuote =
    sellerQuotes.find((q) => q.code === selectedQuoteCode) ?? sellerQuotes[0] ?? quotes[0]

  const [fixAmount, setFixAmount] = useState(
    String(targetQuote?.fixAmountIdr ?? targetQuote?.estimatedTotalIdr ?? 3150000),
  )
  const [shipAmount, setShipAmount] = useState(String(targetQuote?.shippingIdr ?? 130000))
  const [dealNote, setDealNote] = useState(
    targetQuote?.dealNote ??
      'Siap bos, kita pakai sel grade A IR rata, pure nickel 0.2×10mm 2 lapis + BMS bluetooth + packing kayu.',
  )
  const [trackingNo, setTrackingNo] = useState(targetQuote?.trackingNumber ?? '')
  const [qcProofUrl, setQcProofUrl] = useState(targetQuote?.qcProofUrl ?? '')
  const [qcNote, setQcNote] = useState(targetQuote?.qcNote ?? 'Tegangan tiap seri rata 3.62V, tes beban 35A stabil.')

  // Register new workshop form
  const [showRegister, setShowRegister] = useState(false)
  const [regName, setRegName] = useState('')
  const [regCity, setRegCity] = useState('')
  const [regWa, setRegWa] = useState('')
  const [regLabor, setRegLabor] = useState('4500')

  // Quick custom cell form
  const [showCustomCell, setShowCustomCell] = useState(false)
  const [cName, setCName] = useState('')
  const [cMah, setCMah] = useState('4500')
  const [cPrice, setCPrice] = useState('52000')
  const [cQty, setCQty] = useState('100')

  const newPackSvc = seller.services.find((s) => s.kind === 'new_pack')

  const handleRegister = () => {
    if (!regName.trim() || !regWa.trim()) return
    const newId = onRegisterSeller({
      name: regName.trim(),
      city: regCity.trim() || 'Indonesia',
      whatsapp: regWa.trim().replace(/^0/, '62').replace(/\D/g, ''),
      leadTime: '3 hari kerja',
      perCellFeeIdr: Math.max(1000, Number(regLabor) || 4500),
    })
    setSellerId(newId)
    setRegName('')
    setRegCity('')
    setRegWa('')
    setShowRegister(false)
  }

  const handleAddCell = () => {
    const clean = cName.trim()
    if (!clean) return
    const id = `custom-${clean.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`
    onAddCustomCell(
      {
        id,
        name: `${clean} · 21700`,
        shortName: clean,
        brand: clean.split(' ')[0] || 'Custom',
        chemistry: 'NMC',
        formFactor: '21700',
        diameterMm: 21.4,
        thicknessMm: 21.4,
        heightMm: 70.1,
        nominalVoltage: 3.6,
        maxVoltage: 4.2,
        cutoffVoltage: 2.5,
        capacityMah: Math.max(500, Number(cMah) || 4000),
        maxContinuousA: 30,
        internalResistanceMohm: 14,
        weightGrams: 68,
        wrapColor: '#3a7d5c',
        labelColor: '#ffffff',
        defaultPriceIdr: Math.max(5000, Number(cPrice) || 45000),
        custom: true,
      },
      Math.max(0, Number(cQty) || 50),
      seller.id,
    )
    setCName('')
    setShowCustomCell(false)
  }

  return (
    <div>
      <div className="btn-row" style={{ marginBottom: 14, justifyContent: 'space-between' }}>
        <div className="btn-row">
          {sellers.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`btn sm ${s.id === seller.id ? '' : 'ghost'}`}
              onClick={() => setSellerId(s.id)}
            >
              {s.name}
            </button>
          ))}
        </div>
        <button type="button" className="btn sm red" onClick={() => setShowRegister((v) => !v)}>
          {showRegister ? 'Tutup Form' : '+ Daftarkan Bengkel Baru'}
        </button>
      </div>

      {showRegister && (
        <div className="ledger" style={{ marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="sec-h" style={{ marginBottom: 0 }}>
            <span>Daftar Bengkel / Seller Rakit Baru</span>
            <span className="typed" style={{ fontSize: 11 }}>Langsung tampil di daftar seller</span>
          </div>
          <div className="field-grid">
            <div>
              <label className="field-lbl">Nama Bengkel</label>
              <input className="nota-input" placeholder="Mis. EnergiLab Jogja" value={regName} onChange={(e) => setRegName(e.target.value)} />
            </div>
            <div>
              <label className="field-lbl">Kota</label>
              <input className="nota-input" placeholder="Yogyakarta" value={regCity} onChange={(e) => setRegCity(e.target.value)} />
            </div>
            <div>
              <label className="field-lbl">No. WhatsApp Bengkel</label>
              <input className="nota-input" placeholder="081234567890" value={regWa} onChange={(e) => setRegWa(e.target.value)} />
            </div>
            <div>
              <label className="field-lbl">Tarif Jasa Rakit / sel (Rp)</label>
              <input className="nota-input" type="number" step={500} value={regLabor} onChange={(e) => setRegLabor(e.target.value)} />
            </div>
          </div>
          <div className="btn-row">
            <button type="button" className="btn sm" onClick={handleRegister}>
              Aktifkan Bengkel di LiosRakit →
            </button>
          </div>
        </div>
      )}

      <div className="two-col">
        {/* Left: Manage Cell Stock & Services */}
        <div className="col-stack">
          <div>
            <div className="sec-h">
              <span>Stok Sel &amp; Harga · {seller.name}</span>
              <button
                type="button"
                className="btn sm ghost"
                onClick={() => setShowCustomCell((v) => !v)}
              >
                + Tambah Tipe Sel
              </button>
            </div>

            {showCustomCell && (
              <div className="ledger" style={{ marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="field-grid">
                  <div>
                    <label className="field-lbl">Nama Sel (mis. Molicel P45B)</label>
                    <input className="nota-input" value={cName} onChange={(e) => setCName(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-lbl">Kapasitas (mAh)</label>
                    <input className="nota-input" type="number" value={cMah} onChange={(e) => setCMah(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-lbl">Harga / sel (Rp)</label>
                    <input className="nota-input" type="number" value={cPrice} onChange={(e) => setCPrice(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-lbl">Stok Awal (pcs)</label>
                    <input className="nota-input" type="number" value={cQty} onChange={(e) => setCQty(e.target.value)} />
                  </div>
                </div>
                <button type="button" className="btn sm" onClick={handleAddCell}>
                  Simpan Sel ke Stok Bengkel
                </button>
              </div>
            )}

            <table className="nota-table">
              <thead>
                <tr>
                  <th>Tipe Sel</th>
                  <th>Stok (pcs)</th>
                  <th>Harga / sel (Rp)</th>
                </tr>
              </thead>
              <tbody>
                {cells.map((c) => {
                  const st = seller.stock[c.id] ?? { cellId: c.id, stockQty: 0, priceIdr: c.defaultPriceIdr, batchNote: '' }
                  return (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.shortName}</strong>
                        <div style={{ fontSize: 10, opacity: 0.72 }}>{c.formFactor} · {c.chemistry}</div>
                      </td>
                      <td>
                        <input
                          className="nota-input"
                          type="number"
                          min={0}
                          step={10}
                          value={st.stockQty}
                          onChange={(e) => onUpdateStock(seller.id, c.id, Math.max(0, Number(e.target.value) || 0), st.priceIdr)}
                        />
                      </td>
                      <td>
                        <input
                          className="nota-input"
                          type="number"
                          min={5000}
                          step={1000}
                          value={st.priceIdr}
                          onChange={(e) => onUpdateStock(seller.id, c.id, st.stockQty, Math.max(1000, Number(e.target.value) || 0))}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="field-grid">
            <div>
              <label className="field-lbl">Jasa Rakit Baru / sel (Rp)</label>
              <input
                className="nota-input"
                type="number"
                step={500}
                value={newPackSvc?.perCellFeeIdr ?? 4500}
                onChange={(e) =>
                  onUpdateSellerMeta(seller.id, {
                    serviceKind: 'new_pack',
                    perCellFeeIdr: Math.max(0, Number(e.target.value) || 0),
                  })
                }
              />
            </div>
            <div>
              <label className="field-lbl">Estimasi Pengerjaan</label>
              <input
                className="nota-input"
                type="text"
                value={seller.leadTime}
                onChange={(e) => onUpdateSellerMeta(seller.id, { leadTime: e.target.value })}
              />
            </div>
          </div>

          <div className="hand-note">
            Setiap perubahan stok &amp; tarif di sini langsung tampil live di halaman Rakit &amp; Quote pengunjung.
          </div>
        </div>

        {/* Right: Incoming Quote Inbox, Fix Price & QC / Resi Updates */}
        <div className="ledger" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="sec-h" style={{ marginBottom: 0 }}>
            <span>Quote Masuk {targetQuote ? `#${targetQuote.code}` : ''}</span>
            <span style={{ color: 'var(--stamp)' }}>NEGO WA → FIX → QC</span>
          </div>

          {quotes.length > 1 && (
            <div className="btn-row">
              {quotes.slice(0, 5).map((q) => (
                <button
                  key={q.code}
                  type="button"
                  className={`btn sm ${q.code === targetQuote?.code ? '' : 'ghost'}`}
                  onClick={() => {
                    setSelectedQuoteCode(q.code)
                    setFixAmount(String(q.fixAmountIdr ?? q.estimatedTotalIdr))
                    setShipAmount(String(q.shippingIdr ?? 130000))
                    setDealNote(q.dealNote ?? '')
                    setTrackingNo(q.trackingNumber ?? '')
                    setQcProofUrl(q.qcProofUrl ?? '')
                  }}
                >
                  #{q.code}
                </button>
              ))}
            </div>
          )}

          {targetQuote ? (
            <>
              <div>
                <div className="kv">
                  <span>Customer</span>
                  <strong>
                    {targetQuote.customerName} ({targetQuote.customerWhatsapp})
                  </strong>
                </div>
                <div className="kv">
                  <span>Desain Pack</span>
                  <strong>
                    {targetQuote.pack.series}S{targetQuote.pack.parallel}P {targetQuote.cellSnapshot.shortName}
                  </strong>
                </div>
                <div className="kv">
                  <span>Estimasi Sistem</span>
                  <strong>{formatIdr(targetQuote.estimatedTotalIdr)}</strong>
                </div>
              </div>

              <div className="field-grid">
                <div>
                  <label className="field-lbl">Nilai Fix Deal WA (Rp)</label>
                  <input
                    className="nota-input"
                    type="number"
                    step={10000}
                    value={fixAmount}
                    onChange={(e) => setFixAmount(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-lbl">Ongkir + Packing (Rp)</label>
                  <input
                    className="nota-input"
                    type="number"
                    step={5000}
                    value={shipAmount}
                    onChange={(e) => setShipAmount(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="field-lbl">Catatan Kesepakatan WA untuk Customer</label>
                <textarea
                  className="nota-textarea"
                  value={dealNote}
                  onChange={(e) => setDealNote(e.target.value)}
                />
              </div>

              <button
                type="button"
                className="btn full red"
                onClick={() =>
                  onSendFixPrice(
                    targetQuote.code,
                    Math.max(10000, Number(fixAmount) || targetQuote.estimatedTotalIdr),
                    Math.max(0, Number(shipAmount) || 0),
                    dealNote.trim(),
                  )
                }
              >
                Terbitkan Nota Nilai Fix &amp; QRIS ke Customer →
              </button>

              {/* Progress QC & Resi Pengiriman */}
              <div style={{ borderTop: '1.5px dashed var(--rule)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="form-f" style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: '0.05em' }}>
                  UPDATE PROGRES QC &amp; RESI PENGIRIMAN
                </div>
                <div className="field-grid">
                  <div>
                    <label className="field-lbl">Nomor Resi Ekspedisi</label>
                    <input
                      className="nota-input"
                      placeholder="JNE / JTR / Paxel..."
                      value={trackingNo}
                      onChange={(e) => setTrackingNo(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="field-lbl">Link Video / Foto Tes QC</label>
                    <input
                      className="nota-input"
                      placeholder="https://..."
                      value={qcProofUrl}
                      onChange={(e) => setQcProofUrl(e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <label className="field-lbl">Hasil Tes Voltase &amp; IR</label>
                  <input className="nota-input" value={qcNote} onChange={(e) => setQcNote(e.target.value)} />
                </div>
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn sm ghost"
                    onClick={() =>
                      onUpdateQuoteProgress(targetQuote.code, {
                        status: 'qc_testing',
                        qcProofUrl: qcProofUrl.trim() || undefined,
                        qcNote: qcNote.trim() || undefined,
                      })
                    }
                  >
                    Tandai Lolos Tes QC
                  </button>
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() =>
                      onUpdateQuoteProgress(targetQuote.code, {
                        status: 'shipped',
                        trackingNumber: trackingNo.trim() || 'JTR-88291044',
                        qcProofUrl: qcProofUrl.trim() || undefined,
                        qcNote: qcNote.trim() || undefined,
                      })
                    }
                  >
                    Kirim Resi ke Customer →
                  </button>
                </div>
              </div>
            </>
          ) : (
            <p className="typed">Belum ada quote masuk untuk bengkel ini.</p>
          )}
        </div>
      </div>
    </div>
  )
}
