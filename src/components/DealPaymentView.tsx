import { useState } from 'react'
import { renderSVG } from 'uqr'
import { buildWhatsappQuoteUrl, formatIdr } from '../core/bom'
import { evaluatePackElectrical } from '../core/electrical'
import { buildPackLayout } from '../core/layout'
import type { QuoteRecord } from '../core/types'

interface Props {
  quotes: QuoteRecord[]
  activeQuote: QuoteRecord | null
  onSelectQuote: (code: string) => void
  onMarkPaid: (code: string) => void
  onRenewPayment: (code: string) => Promise<void>
  onGoToSeller: () => void
  onToast: (msg: string) => void
}

function isImageUrl(url: string): boolean {
  return url.startsWith('data:image/') || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url)
}

function isVideoUrl(url: string): boolean {
  return url.startsWith('data:video/') || /\.(mp4|mov|webm)(\?|$)/i.test(url)
}

export function DealPaymentView({
  quotes,
  activeQuote,
  onSelectQuote,
  onMarkPaid,
  onRenewPayment,
  onGoToSeller,
  onToast,
}: Props) {
  const [renewing, setRenewing] = useState(false)

  if (!activeQuote) {
    return (
      <div className="ledger">
        <p className="typed">Belum ada quote aktif. Buat quote dari tab Rakit &amp; Quote terlebih dahulu.</p>
      </div>
    )
  }

  const layout = buildPackLayout(activeQuote.pack, activeQuote.cellSnapshot)
  const electrical = evaluatePackElectrical(activeQuote.pack, activeQuote.cellSnapshot, layout)
  const fixReady = activeQuote.fixAmountIdr !== null
  const grandTotal = (activeQuote.fixAmountIdr ?? activeQuote.estimatedTotalIdr) + (activeQuote.shippingIdr ?? 0)
  const isPaid = activeQuote.status === 'paid_building' || activeQuote.status === 'qc_testing' || activeQuote.status === 'shipped'
  const isExpired =
    activeQuote.payment?.status === 'expired' ||
    (!!activeQuote.payment?.expiresAt && !isPaid && Date.parse(activeQuote.payment.expiresAt) < Date.now())

  const permalink = `${window.location.origin}/pesanan/${encodeURIComponent(activeQuote.code)}`

  const waUrl = buildWhatsappQuoteUrl({
    sellerWhatsapp: activeQuote.sellerWhatsapp,
    quoteCode: activeQuote.code,
    sellerName: activeQuote.sellerName,
    pack: activeQuote.pack,
    cell: activeQuote.cellSnapshot,
    electrical,
    layout,
    estimatedTotalIdr: activeQuote.estimatedTotalIdr,
    customerName: activeQuote.customerName,
    customerNote: activeQuote.customerNote,
    trackingUrl: permalink,
  })

  const qrSvg = activeQuote.payment?.qrCode
    ? renderSVG(activeQuote.payment.qrCode, { ecc: 'M', border: 2, pixelSize: 5 })
    : ''

  const copyTrackingLink = () => {
    void navigator.clipboard?.writeText(permalink)
    onToast(`Link tracking ${permalink} disalin.`)
  }

  const handleRenew = async () => {
    setRenewing(true)
    await onRenewPayment(activeQuote.code)
    setRenewing(false)
  }

  return (
    <div>
      {quotes.length > 1 && (
        <div className="btn-row" style={{ marginBottom: 14 }}>
          {quotes.map((q) => (
            <button
              key={q.code}
              type="button"
              className={`btn sm ${q.code === activeQuote.code ? '' : 'ghost'}`}
              onClick={() => onSelectQuote(q.code)}
            >
              #{q.code} · {q.sellerName}
            </button>
          ))}
        </div>
      )}

      <div className="step-bar">
        <div className="st-item done">1. Quote 3D Masuk</div>
        <div className={`st-item ${fixReady || isPaid ? 'done' : 'curr'}`}>2. Nego di WhatsApp</div>
        <div className={`st-item ${isPaid ? 'done' : fixReady ? 'curr' : ''}`}>3. Bayar Nilai Fix</div>
        <div className={`st-item ${isPaid ? 'curr' : ''}`}>4. Dirakit &amp; Video QC</div>
      </div>

      <div className="two-col">
        <div>
          <div className="sec-h">
            <span>Rincian Quote #{activeQuote.code}</span>
            <span>{activeQuote.sellerName}</span>
          </div>
          <div className="kv">
            <span>Customer</span>
            <strong>
              {activeQuote.customerName} ({activeQuote.customerWhatsapp})
            </strong>
          </div>
          <div className="kv">
            <span>Konfigurasi 3D</span>
            <strong>
              {activeQuote.pack.series}S {activeQuote.pack.parallel}P
              {activeQuote.pack.layers > 1 ? ` × ${activeQuote.pack.layers}L` : ''} ({electrical.nominalVoltage}V ·{' '}
              {electrical.capacityAh}Ah · {electrical.energyWh}Wh)
            </strong>
          </div>
          <div className="kv">
            <span>Sel &amp; Jumlah</span>
            <strong>
              {activeQuote.cellSnapshot.name} × {electrical.activeCells} pcs
            </strong>
          </div>
          <div className="kv">
            <span>Dimensi &amp; Berat</span>
            <strong>
              {layout.widthMm}×{layout.depthMm}×{layout.heightMm} mm · ~{electrical.packWeightKg} kg
            </strong>
          </div>
          {activeQuote.customerNote && (
            <div className="kv">
              <span>Catatan Customer</span>
              <strong>{activeQuote.customerNote}</strong>
            </div>
          )}

          <div className="wa-slip">
            <b>Kesepakatan WhatsApp dari Seller</b>
            <div className="hand" style={{ fontSize: 22, lineHeight: 1.15 }}>
              {activeQuote.dealNote
                ? `"${activeQuote.dealNote}"`
                : 'Belum ada nilai fix dari seller — klik tombol WhatsApp di bawah untuk negosiasi detail & ongkir.'}
            </div>
          </div>

          <div className="btn-row" style={{ marginTop: 12 }}>
            <a href={waUrl} target="_blank" rel="noreferrer" className="btn ghost">
              Buka Chat WhatsApp Seller →
            </a>
            <button type="button" className="btn sm ghost" onClick={copyTrackingLink}>
              Salin Link Tracking
            </button>
            {!fixReady && (
              <button type="button" className="btn sm ghost" onClick={onGoToSeller}>
                Masuk Seller Input Nilai Fix
              </button>
            )}
          </div>
        </div>

        <div className="ledger" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="form-f" style={{ fontSize: 14, fontWeight: 800, letterSpacing: '0.06em' }}>
              TAGIHAN NILAI FIX · PERANTARA RAKIT
            </span>
            <span className={`stamp ${isPaid ? 'ok' : ''}`} style={{ fontSize: 12, padding: '2px 7px' }}>
              {isPaid ? 'LUNAS' : isExpired ? 'KEDALUWARSA' : fixReady ? 'NILAI FIX' : 'MENUNGGU FIX'}
            </span>
          </div>

          <div>
            {fixReady && (
              <div className="typed" style={{ fontSize: 12, opacity: 0.72, textDecoration: 'line-through' }}>
                Estimasi awal: {formatIdr(activeQuote.estimatedTotalIdr)}
              </div>
            )}
            <div className="typed" style={{ fontSize: 28, fontWeight: 700, marginTop: 2 }}>
              {formatIdr(grandTotal)}
            </div>
          </div>

          <div>
            <div className="kv">
              <span>{fixReady ? 'Nilai Fix Pack & Jasa (Deal WA)' : 'Estimasi Awal'}</span>
              <strong>{formatIdr(activeQuote.fixAmountIdr ?? activeQuote.estimatedTotalIdr)}</strong>
            </div>
            <div className="kv">
              <span>Ongkir &amp; Packing Kayu</span>
              <strong>{activeQuote.shippingIdr !== null ? formatIdr(activeQuote.shippingIdr) : 'Dibahas di WA'}</strong>
            </div>
            <div className="kv">
              <span>Biaya Perantara / Rekber</span>
              <strong>Rp0 (Promo)</strong>
            </div>
          </div>

          {fixReady && !isPaid && qrSvg && (
            <div className="qris-box">
              <div className="form-f" style={{ fontSize: 13, fontWeight: 800, letterSpacing: '0.06em' }}>
                QRIS · PAY.LIOSTECH.ID ({activeQuote.payment?.billId})
              </div>
              {isExpired ? (
                <div className="typed" style={{ fontSize: 12, color: 'var(--stamp)' }}>
                  QRIS tagihan sudah kedaluwarsa. Klik tombol di bawah untuk menerbitkan QRIS baru.
                </div>
              ) : (
                <div
                  style={{ width: 170, height: 170 }}
                  // SVG generated deterministically by `uqr` from the QRIS string
                  dangerouslySetInnerHTML={{ __html: qrSvg }}
                />
              )}
              <div className="btn-row" style={{ width: '100%' }}>
                {isExpired ? (
                  <button type="button" className="btn full red" disabled={renewing} onClick={() => void handleRenew()}>
                    {renewing ? 'Menerbitkan QRIS Baru…' : 'Buat Ulang QRIS Baru →'}
                  </button>
                ) : (
                  <>
                    <button type="button" className="btn full red" onClick={() => onMarkPaid(activeQuote.code)}>
                      Konfirmasi Pembayaran QRIS (Simulasi) →
                    </button>
                    <button type="button" className="btn sm ghost" disabled={renewing} onClick={() => void handleRenew()}>
                      {renewing ? 'Memperbarui…' : 'Perbarui QRIS'}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {isPaid && (
            <div className="wa-slip" style={{ borderStyle: 'solid' }}>
              <b>
                {activeQuote.status === 'shipped'
                  ? 'Pack Dikirim · Cek Resi'
                  : activeQuote.status === 'qc_testing'
                    ? 'Lolos Tes Voltase & QC'
                    : 'Pembayaran Terverifikasi (Escrow Rakit)'}
              </b>
              <div className="typed" style={{ fontSize: 12 }}>
                {activeQuote.qcNote ? (
                  <div style={{ marginBottom: 4 }}>Hasil QC: {activeQuote.qcNote}</div>
                ) : (
                  <div>
                    Dana ditahan aman di perantara Rakit sampai {activeQuote.sellerName} mengunggah video tes voltase &amp; resi pengiriman.
                  </div>
                )}
                {activeQuote.trackingNumber && (
                  <div style={{ marginTop: 4 }}>
                    <strong>Resi: {activeQuote.trackingNumber}</strong>
                  </div>
                )}
                {activeQuote.qcProofUrl && (
                  <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {isImageUrl(activeQuote.qcProofUrl) && (
                      <img
                        src={activeQuote.qcProofUrl}
                        alt={`Bukti QC #${activeQuote.code}`}
                        style={{ maxHeight: 180, width: '100%', objectFit: 'cover', border: '1.5px solid var(--carbon)', borderRadius: 2 }}
                      />
                    )}
                    {isVideoUrl(activeQuote.qcProofUrl) && (
                      <video
                        src={activeQuote.qcProofUrl}
                        controls
                        style={{ maxHeight: 200, width: '100%', border: '1.5px solid var(--carbon)', borderRadius: 2 }}
                      />
                    )}
                    <a href={activeQuote.qcProofUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--carbon)', fontWeight: 700 }}>
                      Buka Bukti Video / Foto QC Penuh →
                    </a>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
