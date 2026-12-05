import { useEffect, useState } from 'react'
import { formatIdr } from '../core/bom'
import type {
  CellChemistry,
  CellFormFactor,
  CellSpec,
  QuoteRecord,
  Seller,
  SellerPayoutAccount,
  ServiceKind,
} from '../core/types'

export interface SellerMetaPatch {
  leadTime?: string
  warranty?: string
  bmsBasePriceIdr?: number
  accessoriesPackIdr?: number
  serviceKind?: ServiceKind
  baseFeeIdr?: number
  perCellFeeIdr?: number
  payoutAccount?: SellerPayoutAccount | null
  notifyWebhookUrl?: string | null
  telegramChatId?: string | null
}

interface Props {
  sellers: Seller[]
  cells: CellSpec[]
  quotes: QuoteRecord[]
  sessionSellerId: string | null
  onLoginSeller: (sellerId: string, pin: string) => Promise<{ ok: boolean; error?: string }>
  onLogoutSeller: () => Promise<void>
  onChangePin: (currentPin: string, newPin: string) => Promise<{ ok: boolean; error?: string }>
  onUpdateStock: (sellerId: string, cellId: string, stockQty: number, priceIdr: number, batchNote?: string) => void
  onUpdateSellerMeta: (sellerId: string, patch: SellerMetaPatch) => Promise<{ ok: boolean; error?: string }>
  onTestNotify: (sellerId: string) => Promise<{ ok: boolean; channels?: string[]; errors?: string[]; error?: string }>
  onAddCustomCell: (cell: CellSpec, stockQty: number, sellerId: string) => Promise<void>
  onRegisterSeller: (payload: {
    name: string
    city: string
    whatsapp: string
    leadTime: string
    perCellFeeIdr: number
    pin: string
  }) => Promise<string>
  onSendFixPrice: (code: string, fixAmountIdr: number, shippingIdr: number, dealNote: string) => void
  onUploadQcMedia: (code: string, file: File) => Promise<{ ok: boolean; url?: string; error?: string }>
  onUpdateQuoteProgress: (
    code: string,
    patch: { status: QuoteRecord['status']; trackingNumber?: string; qcProofUrl?: string; qcNote?: string },
  ) => void
}

const FORM_DEFAULTS: Record<CellFormFactor, { d: number; t: number; h: number; w: number }> = {
  '18650': { d: 18.4, t: 18.4, h: 65.2, w: 47 },
  '21700': { d: 21.4, t: 21.4, h: 70.1, w: 68 },
  '26650': { d: 26.5, t: 26.5, h: 65.5, w: 94 },
  '32700': { d: 32.4, t: 32.4, h: 70.5, w: 145 },
  prismatic: { d: 72, t: 28, h: 135, w: 495 },
  pouch: { d: 65, t: 10, h: 110, w: 135 },
}

const CHEM_VOLT_DEFAULTS: Record<CellChemistry, { nom: number; max: number; cut: number }> = {
  NMC: { nom: 3.6, max: 4.2, cut: 2.5 },
  NCA: { nom: 3.6, max: 4.2, cut: 2.5 },
  LiFePO4: { nom: 3.2, max: 3.65, cut: 2.5 },
  LiPo: { nom: 3.7, max: 4.2, cut: 3.0 },
}

function isImageProof(url: string): boolean {
  if (!url) return false
  if (url.startsWith('data:image/')) return true
  return /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url)
}

export function SellerDashboard({
  sellers,
  cells,
  quotes,
  sessionSellerId,
  onLoginSeller,
  onLogoutSeller,
  onChangePin,
  onUpdateStock,
  onUpdateSellerMeta,
  onTestNotify,
  onAddCustomCell,
  onRegisterSeller,
  onSendFixPrice,
  onUploadQcMedia,
  onUpdateQuoteProgress,
}: Props) {
  // Login state
  const [loginSellerId, setLoginSellerId] = useState(sellers[0]?.id ?? '')
  const [loginPin, setLoginPin] = useState('')
  const [loginBusy, setLoginBusy] = useState(false)
  const [loginErr, setLoginErr] = useState<string | null>(null)

  const seller = sellers.find((s) => s.id === sessionSellerId) ?? null
  const sellerQuotes = seller ? quotes.filter((q) => q.sellerId === seller.id) : []
  const [selectedQuoteCode, setSelectedQuoteCode] = useState<string>('')
  const targetQuote =
    sellerQuotes.find((q) => q.code === selectedQuoteCode) ?? sellerQuotes[0] ?? null

  const [fixAmount, setFixAmount] = useState('')
  const [shipAmount, setShipAmount] = useState('130000')
  const [dealNote, setDealNote] = useState('')
  const [trackingNo, setTrackingNo] = useState('')
  const [qcProofUrl, setQcProofUrl] = useState('')
  const [qcNote, setQcNote] = useState('Tegangan tiap seri rata 3.62V, tes beban 35A stabil.')
  const [uploadingQc, setUploadingQc] = useState(false)
  const [uploadErr, setUploadErr] = useState<string | null>(null)

  // Workshop settings & security panel
  const [showSettings, setShowSettings] = useState(false)
  const [oldPin, setOldPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [pinMsg, setPinMsg] = useState<string | null>(null)
  const [bankName, setBankName] = useState(seller?.payoutAccount?.bankName ?? 'BCA')
  const [accountNumber, setAccountNumber] = useState(seller?.payoutAccount?.accountNumber ?? '')
  const [accountHolder, setAccountHolder] = useState(seller?.payoutAccount?.accountHolder ?? '')
  const [webhookUrl, setWebhookUrl] = useState(seller?.notifyWebhookUrl ?? '')
  const [tgChatId, setTgChatId] = useState(seller?.telegramChatId ?? '')
  const [notifyMsg, setNotifyMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!seller) return
    setBankName(seller.payoutAccount?.bankName ?? 'BCA')
    setAccountNumber(seller.payoutAccount?.accountNumber ?? '')
    setAccountHolder(seller.payoutAccount?.accountHolder ?? '')
    setWebhookUrl(seller.notifyWebhookUrl ?? '')
    setTgChatId(seller.telegramChatId ?? '')
  }, [seller?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!targetQuote) return
    setSelectedQuoteCode(targetQuote.code)
    setFixAmount(String(targetQuote.fixAmountIdr ?? targetQuote.estimatedTotalIdr))
    setShipAmount(String(targetQuote.shippingIdr ?? 130000))
    setDealNote(
      targetQuote.dealNote ??
        'Siap bos, kita pakai sel grade A IR rata, pure nickel 0.2×10mm 2 lapis + BMS bluetooth + packing kayu.',
    )
    setTrackingNo(targetQuote.trackingNumber ?? '')
    setQcProofUrl(targetQuote.qcProofUrl ?? '')
    setQcNote(targetQuote.qcNote ?? 'Tegangan tiap seri rata 3.62V, tes beban 35A stabil.')
  }, [targetQuote?.code]) // eslint-disable-line react-hooks/exhaustive-deps

  // Register new workshop form
  const [showRegister, setShowRegister] = useState(false)
  const [regName, setRegName] = useState('')
  const [regCity, setRegCity] = useState('')
  const [regWa, setRegWa] = useState('')
  const [regLabor, setRegLabor] = useState('4500')
  const [regPin, setRegPin] = useState('')
  const [regBusy, setRegBusy] = useState(false)

  // Full Custom Cell Editor form
  const [showCustomCell, setShowCustomCell] = useState(false)
  const [cName, setCName] = useState('')
  const [cBrand, setCBrand] = useState('')
  const [cChem, setCChem] = useState<CellChemistry>('NMC')
  const [cForm, setCForm] = useState<CellFormFactor>('21700')
  const [cDia, setCDia] = useState('21.4')
  const [cThick, setCThick] = useState('21.4')
  const [cHeight, setCHeight] = useState('70.1')
  const [cNomV, setCNomV] = useState('3.6')
  const [cMaxV, setCMaxV] = useState('4.2')
  const [cMah, setCMah] = useState('4500')
  const [cAmps, setCAmps] = useState('35')
  const [cIr, setCIr] = useState('13')
  const [cWeight, setCWeight] = useState('68')
  const [cColor, setCColor] = useState('#3a7d5c')
  const [cPrice, setCPrice] = useState('52000')
  const [cQty, setCQty] = useState('100')

  const handleFormFactorChange = (ff: CellFormFactor) => {
    setCForm(ff)
    const d = FORM_DEFAULTS[ff]
    setCDia(String(d.d))
    setCThick(String(d.t))
    setCHeight(String(d.h))
    setCWeight(String(d.w))
  }

  const handleChemChange = (chem: CellChemistry) => {
    setCChem(chem)
    const v = CHEM_VOLT_DEFAULTS[chem]
    setCNomV(String(v.nom))
    setCMaxV(String(v.max))
  }

  const handleLogin = async (sid: string, pinVal: string) => {
    setLoginBusy(true)
    setLoginErr(null)
    const res = await onLoginSeller(sid, pinVal)
    setLoginBusy(false)
    if (!res.ok) setLoginErr(res.error || 'PIN bengkel salah.')
    else setLoginPin('')
  }

  const handleRegister = async () => {
    if (!regName.trim() || !regWa.trim()) return
    const cleanPin = (regPin.trim() || '1234').slice(0, 32)
    if (cleanPin.length < 4) {
      setLoginErr('PIN bengkel minimal 4 karakter.')
      return
    }
    setRegBusy(true)
    await onRegisterSeller({
      name: regName.trim(),
      city: regCity.trim() || 'Indonesia',
      whatsapp: regWa.trim().replace(/^0/, '62').replace(/\D/g, ''),
      leadTime: '3 hari kerja',
      perCellFeeIdr: Math.max(1000, Number(regLabor) || 4500),
      pin: cleanPin,
    })
    setRegBusy(false)
    setRegName('')
    setRegCity('')
    setRegWa('')
    setRegPin('')
    setShowRegister(false)
  }

  const handleAddCell = async () => {
    if (!seller) return
    const clean = cName.trim()
    if (!clean) return
    const id = `custom-${clean.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`
    const nomV = Math.max(1.2, Number(cNomV) || CHEM_VOLT_DEFAULTS[cChem].nom)
    const maxV = Math.max(nomV + 0.1, Number(cMaxV) || CHEM_VOLT_DEFAULTS[cChem].max)
    const dia = Math.max(8, Number(cDia) || 21.4)
    const thick = cForm === 'prismatic' || cForm === 'pouch' ? Math.max(4, Number(cThick) || 12) : dia
    await onAddCustomCell(
      {
        id,
        name: `${clean} · ${cForm.toUpperCase()}`,
        shortName: clean,
        brand: cBrand.trim() || clean.split(' ')[0] || 'Custom',
        chemistry: cChem,
        formFactor: cForm,
        diameterMm: dia,
        thicknessMm: thick,
        heightMm: Math.max(20, Number(cHeight) || 70.1),
        nominalVoltage: nomV,
        maxVoltage: maxV,
        cutoffVoltage: CHEM_VOLT_DEFAULTS[cChem].cut,
        capacityMah: Math.max(500, Number(cMah) || 4000),
        maxContinuousA: Math.max(2, Number(cAmps) || 25),
        internalResistanceMohm: Math.max(1, Number(cIr) || 15),
        weightGrams: Math.max(10, Number(cWeight) || 68),
        wrapColor: cColor || '#3a7d5c',
        labelColor: '#ffffff',
        defaultPriceIdr: Math.max(5000, Number(cPrice) || 45000),
        custom: true,
      },
      Math.max(0, Number(cQty) || 50),
      seller.id,
    )
    setCName('')
    setCBrand('')
    setShowCustomCell(false)
  }

  const handleQcFilePick = async (file: File | null) => {
    if (!file || !targetQuote) return
    setUploadingQc(true)
    setUploadErr(null)
    const res = await onUploadQcMedia(targetQuote.code, file)
    setUploadingQc(false)
    if (res.ok && res.url) setQcProofUrl(res.url)
    else setUploadErr(res.error || 'Gagal mengunggah bukti QC.')
  }

  const handleChangePin = async () => {
    setPinMsg(null)
    const res = await onChangePin(oldPin, newPin)
    if (res.ok) {
      setPinMsg('PIN bengkel berhasil diperbarui!')
      setOldPin('')
      setNewPin('')
    } else {
      setPinMsg(res.error || 'Gagal mengganti PIN.')
    }
  }

  const handleSavePayoutAndNotify = async () => {
    if (!seller) return
    setNotifyMsg(null)
    const res = await onUpdateSellerMeta(seller.id, {
      payoutAccount:
        accountNumber.trim() && accountHolder.trim()
          ? { bankName: bankName.trim() || 'BCA', accountNumber: accountNumber.trim(), accountHolder: accountHolder.trim() }
          : null,
      notifyWebhookUrl: webhookUrl.trim() || null,
      telegramChatId: tgChatId.trim() || null,
    })
    setNotifyMsg(res.ok ? 'Pengaturan pencairan & notifikasi tersimpan di D1.' : res.error || 'Gagal menyimpan pengaturan.')
  }

  const handleTestNotify = async () => {
    if (!seller) return
    setNotifyMsg('Mengirim tes notifikasi…')
    const res = await onTestNotify(seller.id)
    if (res.ok) setNotifyMsg(`Terkirim via: ${(res.channels || []).join(', ')}!`)
    else setNotifyMsg(res.error || res.errors?.join('; ') || 'Belum ada Webhook HTTPS / Telegram Chat ID yang aktif.')
  }

  const registerForm = showRegister && (
    <div className="ledger" style={{ marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="sec-h" style={{ marginBottom: 0 }}>
        <span>Daftar Bengkel / Seller Rakit Baru</span>
        <span className="typed" style={{ fontSize: 11 }}>Otomatis login &amp; tampil di katalog</span>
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
        <div>
          <label className="field-lbl">PIN Login Bengkel (min. 4 digit)</label>
          <input
            className="nota-input"
            type="password"
            placeholder="Mis. 4821 (default 1234)"
            value={regPin}
            onChange={(e) => setRegPin(e.target.value)}
          />
        </div>
      </div>
      <div className="btn-row">
        <button type="button" className="btn sm" disabled={regBusy} onClick={() => void handleRegister()}>
          {regBusy ? 'Mendaftarkan…' : 'Aktifkan Bengkel di LiosRakit →'}
        </button>
      </div>
    </div>
  )

  if (!seller) {
    return (
      <div>
        <div className="btn-row" style={{ marginBottom: 14, justifyContent: 'space-between' }}>
          <span className="form-f" style={{ fontSize: 13.5, fontWeight: 800, letterSpacing: '0.06em' }}>
            AKSES BENGKEL TERPROTEKSI · MASUK DENGAN PIN
          </span>
          <button type="button" className="btn sm red" onClick={() => setShowRegister((v) => !v)}>
            {showRegister ? 'Tutup Form' : '+ Daftarkan Bengkel Baru'}
          </button>
        </div>

        {registerForm}

        <div className="ledger" style={{ maxWidth: 520, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="sec-h" style={{ marginBottom: 0 }}>
            <span>Masuk Dashboard Seller</span>
            <span className="typed" style={{ fontSize: 11 }}>Rate-Limited · HttpOnly Cookie</span>
          </div>
          <div className="field-grid">
            <div>
              <label className="field-lbl">Pilih Bengkel</label>
              <select
                className="nota-select"
                value={loginSellerId}
                onChange={(e) => setLoginSellerId(e.target.value)}
              >
                {sellers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.city})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-lbl">PIN Bengkel</label>
              <input
                className="nota-input"
                type="password"
                placeholder="Demo PIN: 1234"
                value={loginPin}
                onChange={(e) => setLoginPin(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && loginSellerId && loginPin) {
                    void handleLogin(loginSellerId, loginPin)
                  }
                }}
              />
            </div>
          </div>

          {loginErr && (
            <div className="typed" style={{ fontSize: 12, color: 'var(--stamp)', fontWeight: 700 }}>
              {loginErr}
            </div>
          )}

          <div className="btn-row">
            <button
              type="button"
              className="btn sm"
              disabled={loginBusy || !loginSellerId}
              onClick={() => void handleLogin(loginSellerId, loginPin || '1234')}
            >
              {loginBusy ? 'Memverifikasi…' : 'Masuk Dashboard Bengkel →'}
            </button>
            <button
              type="button"
              className="btn sm ghost"
              disabled={loginBusy || !loginSellerId}
              onClick={() => void handleLogin(loginSellerId, '1234')}
            >
              Masuk Demo (PIN 1234)
            </button>
          </div>
          <div className="hand-note">
            Data quote customer diisolasi hanya untuk bengkel yang login. Kamu bisa ganti PIN kapan saja di Pengaturan Bengkel.
          </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="btn-row" style={{ marginBottom: 14, justifyContent: 'space-between', alignItems: 'center' }}>
        <div className="btn-row" style={{ alignItems: 'center' }}>
          <span className="mini-stamp">TERAUTENTIKASI</span>
          <strong className="typed" style={{ fontSize: 13 }}>
            {seller.name} ({seller.city}) · ★ {seller.rating} ({seller.completedPacks} selesai)
          </strong>
          <button type="button" className="btn sm ghost" onClick={() => setShowSettings((v) => !v)}>
            {showSettings ? 'Tutup Pengaturan' : '⚙ Tarif, Rekening, Notifikasi & PIN'}
          </button>
          <button type="button" className="btn sm ghost" onClick={() => void onLogoutSeller()}>
            Keluar
          </button>
        </div>
        <button type="button" className="btn sm red" onClick={() => setShowRegister((v) => !v)}>
          {showRegister ? 'Tutup Form' : '+ Daftarkan Bengkel Baru'}
        </button>
      </div>

      {registerForm}

      {showSettings && (
        <div className="ledger" style={{ marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="sec-h" style={{ marginBottom: 0 }}>
            <span>Pengaturan Lengkap Bengkel · {seller.name}</span>
            <span className="typed" style={{ fontSize: 11 }}>Tersimpan di Cloudflare D1</span>
          </div>

          {/* All 4 Services Rate Table */}
          <div>
            <div className="form-f" style={{ fontSize: 12, fontWeight: 800, marginBottom: 6 }}>
              TARIF 4 LAYANAN BENGKEL
            </div>
            <table className="nota-table">
              <thead>
                <tr>
                  <th>Layanan</th>
                  <th>Biaya Dasar (Rp)</th>
                  <th>Biaya / Sel (Rp)</th>
                </tr>
              </thead>
              <tbody>
                {seller.services.map((svc) => (
                  <tr key={svc.kind}>
                    <td><strong>{svc.label}</strong></td>
                    <td>
                      <input
                        className="nota-input"
                        type="number"
                        step={5000}
                        value={svc.baseFeeIdr}
                        onChange={(e) =>
                          void onUpdateSellerMeta(seller.id, {
                            serviceKind: svc.kind,
                            baseFeeIdr: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                      />
                    </td>
                    <td>
                      <input
                        className="nota-input"
                        type="number"
                        step={500}
                        value={svc.perCellFeeIdr}
                        onChange={(e) =>
                          void onUpdateSellerMeta(seller.id, {
                            serviceKind: svc.kind,
                            perCellFeeIdr: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* General workshop metadata */}
          <div className="field-grid">
            <div>
              <label className="field-lbl">Estimasi Pengerjaan</label>
              <input
                className="nota-input"
                value={seller.leadTime}
                onChange={(e) => void onUpdateSellerMeta(seller.id, { leadTime: e.target.value })}
              />
            </div>
            <div>
              <label className="field-lbl">Garansi Bengkel</label>
              <input
                className="nota-input"
                value={seller.warranty}
                onChange={(e) => void onUpdateSellerMeta(seller.id, { warranty: e.target.value })}
              />
            </div>
            <div>
              <label className="field-lbl">Harga Dasar BMS (Rp)</label>
              <input
                className="nota-input"
                type="number"
                step={10000}
                value={seller.bmsBasePriceIdr}
                onChange={(e) => void onUpdateSellerMeta(seller.id, { bmsBasePriceIdr: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
            <div>
              <label className="field-lbl">Paket Aksesori (Kabel/XT/Wrap, Rp)</label>
              <input
                className="nota-input"
                type="number"
                step={10000}
                value={seller.accessoriesPackIdr}
                onChange={(e) => void onUpdateSellerMeta(seller.id, { accessoriesPackIdr: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
          </div>

          {/* Payout & Notifications */}
          <div style={{ borderTop: '1px dashed var(--rule)', paddingTop: 10 }}>
            <div className="form-f" style={{ fontSize: 12, fontWeight: 800, marginBottom: 6 }}>
              REKENING PENCAIRAN ESCROW &amp; NOTIFIKASI OTOMATIS (WEBHOOK / TELEGRAM)
            </div>
            <div className="field-grid">
              <div>
                <label className="field-lbl">Bank / E-Wallet</label>
                <input className="nota-input" placeholder="BCA / Mandiri / GoPay" value={bankName} onChange={(e) => setBankName(e.target.value)} />
              </div>
              <div>
                <label className="field-lbl">Nomor Rekening</label>
                <input className="nota-input" placeholder="1234567890" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
              </div>
              <div>
                <label className="field-lbl">Atas Nama</label>
                <input className="nota-input" placeholder="Nama pemilik rekening" value={accountHolder} onChange={(e) => setAccountHolder(e.target.value)} />
              </div>
              <div>
                <label className="field-lbl">Webhook HTTPS (Discord / Slack / n8n)</label>
                <input
                  className="nota-input"
                  placeholder="https://discord.com/api/webhooks/..."
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                />
              </div>
              <div>
                <label className="field-lbl">Telegram Chat ID (Opsional)</label>
                <input
                  className="nota-input"
                  placeholder="Mis. 123456789"
                  value={tgChatId}
                  onChange={(e) => setTgChatId(e.target.value)}
                />
              </div>
            </div>
            <div className="btn-row" style={{ marginTop: 8 }}>
              <button type="button" className="btn sm" onClick={() => void handleSavePayoutAndNotify()}>
                Simpan Rekening &amp; Notifikasi
              </button>
              <button type="button" className="btn sm ghost" onClick={() => void handleTestNotify()}>
                Kirim Tes Notifikasi →
              </button>
            </div>
            {notifyMsg && <div className="typed" style={{ fontSize: 11.5, marginTop: 6 }}>{notifyMsg}</div>}
          </div>

          {/* Change Workshop PIN */}
          <div style={{ borderTop: '1px dashed var(--rule)', paddingTop: 10 }}>
            <div className="form-f" style={{ fontSize: 12, fontWeight: 800, marginBottom: 6 }}>
              GANTI PIN LOGIN BENGKEL
            </div>
            <div className="field-grid">
              <div>
                <label className="field-lbl">PIN Lama</label>
                <input className="nota-input" type="password" placeholder="Default: 1234" value={oldPin} onChange={(e) => setOldPin(e.target.value)} />
              </div>
              <div>
                <label className="field-lbl">PIN Baru (min. 4 karakter)</label>
                <input className="nota-input" type="password" placeholder="PIN baru bengkel" value={newPin} onChange={(e) => setNewPin(e.target.value)} />
              </div>
            </div>
            <div className="btn-row" style={{ marginTop: 8 }}>
              <button type="button" className="btn sm red" onClick={() => void handleChangePin()}>
                Perbarui PIN Bengkel
              </button>
            </div>
            {pinMsg && <div className="typed" style={{ fontSize: 11.5, marginTop: 6 }}>{pinMsg}</div>}
          </div>
        </div>
      )}

      <div className="two-col">
        {/* Left: Manage Cell Stock & Batch Notes */}
        <div className="col-stack">
          <div>
            <div className="sec-h">
              <span>Stok Sel, Harga &amp; Batch · {seller.name}</span>
              <button
                type="button"
                className="btn sm ghost"
                onClick={() => setShowCustomCell((v) => !v)}
              >
                {showCustomCell ? 'Tutup Editor Sel' : '+ Tambah Sel Custom (D1)'}
              </button>
            </div>

            {showCustomCell && (
              <div className="ledger" style={{ marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="form-f" style={{ fontSize: 12, fontWeight: 800, letterSpacing: '0.05em' }}>
                  EDITOR SEL CUSTOM LENGKAP (TERSIMPAN DI D1 UNTUK SEMUA PENGUNJUNG)
                </div>
                <div className="field-grid">
                  <div>
                    <label className="field-lbl">Nama Sel (mis. Molicel P45B)</label>
                    <input className="nota-input" placeholder="Molicel P45B" value={cName} onChange={(e) => setCName(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-lbl">Merek</label>
                    <input className="nota-input" placeholder="Molicel / EVE / CATL" value={cBrand} onChange={(e) => setCBrand(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-lbl">Kimia Sel</label>
                    <select className="nota-select" value={cChem} onChange={(e) => handleChemChange(e.target.value as CellChemistry)}>
                      <option value="NMC">NMC (3.6V / 4.2V)</option>
                      <option value="NCA">NCA (3.6V / 4.2V)</option>
                      <option value="LiFePO4">LiFePO4 (3.2V / 3.65V)</option>
                      <option value="LiPo">LiPo (3.7V / 4.2V)</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-lbl">Form Factor</label>
                    <select className="nota-select" value={cForm} onChange={(e) => handleFormFactorChange(e.target.value as CellFormFactor)}>
                      <option value="18650">18650 Silinder</option>
                      <option value="21700">21700 Silinder</option>
                      <option value="26650">26650 Silinder</option>
                      <option value="32700">32700 Silinder</option>
                      <option value="prismatic">Prismatic Kotak</option>
                      <option value="pouch">Pouch LiPo</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-lbl">{cForm === 'prismatic' || cForm === 'pouch' ? 'Lebar (mm)' : 'Diameter (mm)'}</label>
                    <input className="nota-input" type="number" step="0.1" value={cDia} onChange={(e) => setCDia(e.target.value)} />
                  </div>
                  {(cForm === 'prismatic' || cForm === 'pouch') && (
                    <div>
                      <label className="field-lbl">Tebal (mm)</label>
                      <input className="nota-input" type="number" step="0.1" value={cThick} onChange={(e) => setCThick(e.target.value)} />
                    </div>
                  )}
                  <div>
                    <label className="field-lbl">Tinggi (mm)</label>
                    <input className="nota-input" type="number" step="0.1" value={cHeight} onChange={(e) => setCHeight(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-lbl">Volt Nominal / Max (V)</label>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <input className="nota-input" type="number" step="0.1" value={cNomV} onChange={(e) => setCNomV(e.target.value)} />
                      <input className="nota-input" type="number" step="0.05" value={cMaxV} onChange={(e) => setCMaxV(e.target.value)} />
                    </div>
                  </div>
                  <div>
                    <label className="field-lbl">Kapasitas (mAh)</label>
                    <input className="nota-input" type="number" value={cMah} onChange={(e) => setCMah(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-lbl">Max Kontinu (A)</label>
                    <input className="nota-input" type="number" value={cAmps} onChange={(e) => setCAmps(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-lbl">IR (mΩ) &amp; Berat (g)</label>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <input className="nota-input" type="number" value={cIr} onChange={(e) => setCIr(e.target.value)} title="Internal Resistance mOhm" />
                      <input className="nota-input" type="number" value={cWeight} onChange={(e) => setCWeight(e.target.value)} title="Berat gram" />
                    </div>
                  </div>
                  <div>
                    <label className="field-lbl">Harga / sel (Rp)</label>
                    <input className="nota-input" type="number" step={1000} value={cPrice} onChange={(e) => setCPrice(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-lbl">Stok Awal (pcs) &amp; Warna Wrap</label>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input className="nota-input" type="number" value={cQty} onChange={(e) => setCQty(e.target.value)} />
                      <input
                        type="color"
                        value={cColor}
                        onChange={(e) => setCColor(e.target.value)}
                        title="Warna PVC sleeve sel"
                        style={{ width: 34, height: 30, padding: 0, border: '1.5px solid var(--carbon)', background: 'none', cursor: 'pointer' }}
                      />
                    </div>
                  </div>
                </div>
                <button type="button" className="btn sm" onClick={() => void handleAddCell()}>
                  Simpan Sel Custom ke D1 &amp; Stok →
                </button>
              </div>
            )}

            <table className="nota-table">
              <thead>
                <tr>
                  <th>Tipe Sel</th>
                  <th>Stok</th>
                  <th>Harga (Rp)</th>
                  <th>Catatan Batch / IR</th>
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
                          style={{ width: 68 }}
                          value={st.stockQty}
                          onChange={(e) =>
                            onUpdateStock(seller.id, c.id, Math.max(0, Number(e.target.value) || 0), st.priceIdr, st.batchNote)
                          }
                        />
                      </td>
                      <td>
                        <input
                          className="nota-input"
                          type="number"
                          min={5000}
                          step={1000}
                          style={{ width: 88 }}
                          value={st.priceIdr}
                          onChange={(e) =>
                            onUpdateStock(seller.id, c.id, st.stockQty, Math.max(1000, Number(e.target.value) || 0), st.batchNote)
                          }
                        />
                      </td>
                      <td>
                        <input
                          className="nota-input"
                          placeholder="Batch 2026 · IR 12mΩ"
                          value={st.batchNote || ''}
                          onChange={(e) => onUpdateStock(seller.id, c.id, st.stockQty, st.priceIdr, e.target.value)}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="hand-note">
            Semua stok, catatan batch, sel custom, tarif 4 layanan, dan pengaturan notifikasi tersimpan di D1 dan langsung aktif di halaman Rakit.
          </div>
        </div>

        {/* Right: Incoming Quote Inbox, Fix Price & QC / Resi Updates */}
        <div className="ledger" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="sec-h" style={{ marginBottom: 0 }}>
            <span>Quote Masuk {targetQuote ? `#${targetQuote.code}` : ''}</span>
            <span style={{ color: 'var(--stamp)' }}>NEGO WA → FIX → QC</span>
          </div>

          {sellerQuotes.length > 1 && (
            <div className="btn-row">
              {sellerQuotes.slice(0, 6).map((q) => (
                <button
                  key={q.code}
                  type="button"
                  className={`btn sm ${q.code === targetQuote?.code ? '' : 'ghost'}`}
                  onClick={() => setSelectedQuoteCode(q.code)}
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
                    {targetQuote.pack.series}S{targetQuote.pack.parallel}P
                    {targetQuote.pack.layers > 1 ? ` × ${targetQuote.pack.layers}L` : ''} {targetQuote.cellSnapshot.shortName}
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

              {/* Progress QC & Resi Pengiriman + R2 Upload */}
              <div style={{ borderTop: '1.5px dashed var(--rule)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="form-f" style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: '0.05em' }}>
                  UPDATE PROGRES QC, BUKTI R2 &amp; RESI PENGIRIMAN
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
                    <label className="field-lbl">Upload Foto / Video QC (R2, maks 15 MB)</label>
                    <input
                      className="nota-input"
                      type="file"
                      accept="image/*,video/*"
                      disabled={uploadingQc}
                      onChange={(e) => void handleQcFilePick(e.target.files?.[0] ?? null)}
                      style={{ padding: '4px 6px' }}
                    />
                  </div>
                </div>
                {uploadingQc && <div className="typed" style={{ fontSize: 11 }}>Mengunggah bukti QC ke Cloudflare R2…</div>}
                {uploadErr && <div className="typed" style={{ fontSize: 11, color: 'var(--stamp)' }}>{uploadErr}</div>}

                <div>
                  <label className="field-lbl">Link Bukti Foto / Video QC (otomatis terisi saat upload)</label>
                  <input
                    className="nota-input"
                    placeholder="https://... atau /api/media/qc/..."
                    value={qcProofUrl}
                    onChange={(e) => setQcProofUrl(e.target.value)}
                  />
                </div>

                {isImageProof(qcProofUrl) && (
                  <img
                    src={qcProofUrl}
                    alt="Preview bukti QC"
                    style={{ maxHeight: 140, width: '100%', objectFit: 'cover', border: '1.5px solid var(--carbon)', borderRadius: 2 }}
                  />
                )}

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
            <p className="typed">Belum ada quote masuk untuk bengkel {seller.name}.</p>
          )}
        </div>
      </div>
    </div>
  )
}
