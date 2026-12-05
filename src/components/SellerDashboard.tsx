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
  onSendFixPrice: (code: string, fixAmountIdr: number, shippingIdr: number, dealNote: string) => void
}

export function SellerDashboard({
  sellers,
  cells,
  quotes,
  onUpdateStock,
  onUpdateSellerMeta,
  onAddCustomCell,
  onSendFixPrice,
}: Props) {
  const [sellerId, setSellerId] = useState(sellers[0]?.id ?? '')
  const seller = sellers.find((s) => s.id === sellerId) ?? sellers[0]
  const sellerQuotes = quotes.filter((q) => q.sellerId === seller.id)
  const targetQuote = sellerQuotes[0] ?? quotes[0]

  const [fixAmount, setFixAmount] = useState(
    String(targetQuote?.fixAmountIdr ?? targetQuote?.estimatedTotalIdr ?? 3150000),
  )
  const [shipAmount, setShipAmount] = useState(String(targetQuote?.shippingIdr ?? 130000))
  const [dealNote, setDealNote] = useState(
    targetQuote?.dealNote ??
      'Siap bos, kita pakai sel grade A IR rata, pure nickel 0.2×10mm 2 lapis + BMS bluetooth + packing kayu.',
  )

  // Quick custom cell form
  const [showCustomCell, setShowCustomCell] = useState(false)
  const [cName, setCName] = useState('')
  const [cMah, setCMah] = useState('4500')
  const [cPrice, setCPrice] = useState('52000')
  const [cQty, setCQty] = useState('100')

  const newPackSvc = seller.services.find((s) => s.kind === 'new_pack')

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
      <div className="btn-row" style={{ marginBottom: 14 }}>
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

        {/* Right: Incoming Quote Inbox & Send Fix Price */}
        <div className="ledger" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="sec-h" style={{ marginBottom: 0 }}>
            <span>Quote Masuk {targetQuote ? `#${targetQuote.code}` : ''}</span>
            <span style={{ color: 'var(--stamp)' }}>NEGO WA → FIX</span>
          </div>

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
            </>
          ) : (
            <p className="typed">Belum ada quote masuk untuk bengkel ini.</p>
          )}
        </div>
      </div>
    </div>
  )
}
