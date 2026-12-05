import { estimateSellerQuote } from './bom'
import { DEFAULT_CELLS, DEFAULT_PACK, DEFAULT_SELLERS } from './catalog'
import { evaluatePackElectrical } from './electrical'
import { buildPackLayout } from './layout'
import type {
  CellSpec,
  McpToolLogEntry,
  PackConfig,
  QuotePayment,
  QuoteRecord,
  Seller,
  SellerPayoutAccount,
  ServiceKind,
  ViewState,
} from './types'

const STORAGE_KEY = 'rakit_state_v1'

export interface RakitState {
  cells: CellSpec[]
  sellers: Seller[]
  selectedSellerId: string
  pack: PackConfig
  view: ViewState
  quotes: QuoteRecord[]
  activeQuoteCode: string | null
  mcpLog: McpToolLogEntry[]
  apiConnected: boolean
  sessionSellerId: string | null
  paymentMode: 'live' | 'demo'
}

function makeSeedQuote(): QuoteRecord {
  const seller = DEFAULT_SELLERS[0]
  const cell = DEFAULT_CELLS[0]
  const layout = buildPackLayout(DEFAULT_PACK, cell)
  const elec = evaluatePackElectrical(DEFAULT_PACK, cell, layout)
  const est = estimateSellerQuote(seller, DEFAULT_PACK, cell, layout, elec)
  const now = new Date().toISOString()
  const fixAmount = Math.round(est.totalIdr / 10000) * 10000
  const shipping = 130000
  return {
    code: 'RK-4821',
    createdAt: now,
    updatedAt: now,
    status: 'fix_price_ready',
    sellerId: seller.id,
    sellerName: seller.name,
    sellerWhatsapp: seller.whatsapp,
    customerName: 'Budi Santoso',
    customerWhatsapp: '081388209910',
    customerNote: 'Buat frame e-bike lipat, minta tes IR tiap sel & video voltase sebelum kirim.',
    pack: { ...DEFAULT_PACK },
    cellSnapshot: cell,
    estimatedTotalIdr: est.totalIdr,
    fixAmountIdr: fixAmount,
    shippingIdr: shipping,
    dealNote:
      'Siap bos, Molicel P42A batch baru (IR 12mΩ rata), pure nickel 0.2×10mm 2 lapis + BMS JBD 40A bluetooth + packing kayu JNE Trucking.',
    trackingNumber: null,
    payment: {
      billId: 'RKRK4821-1',
      status: 'pending',
      amountIdr: fixAmount + shipping,
      qrCode: `00020101021226660016ID.LIOSTECH.RAKIT01189360050300000898240210RKRK4821010303UMI5204573253033605407${fixAmount + shipping}5802ID5914LIOSRAKIT ID6007BANDUNG6304A1B2`,
      paymentUrl: 'https://pay.liostech.id/q/RKRK4821-1',
      expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
      paidAt: null,
    },
  }
}

export function createInitialState(): RakitState {
  const seed = makeSeedQuote()
  const base: RakitState = {
    cells: DEFAULT_CELLS,
    sellers: DEFAULT_SELLERS,
    selectedSellerId: DEFAULT_SELLERS[0].id,
    pack: { ...DEFAULT_PACK },
    view: {
      exploded: 0,
      cameraPreset: 'iso',
      showNickel: true,
      showBms: true,
      showHolders: true,
      showWrap: false,
      show2DMap: false,
      buildStep: null,
    },
    quotes: [seed],
    activeQuoteCode: seed.code,
    mcpLog: [],
    apiConnected: false,
    sessionSellerId: null,
    paymentMode: 'demo',
  }
  if (typeof window === 'undefined') return base
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return base
    const parsed = JSON.parse(raw) as Partial<RakitState>
    return {
      ...base,
      cells: Array.isArray(parsed.cells) && parsed.cells.length > 0 ? parsed.cells : base.cells,
      sellers: Array.isArray(parsed.sellers) && parsed.sellers.length > 0 ? parsed.sellers : base.sellers,
      selectedSellerId: parsed.selectedSellerId || base.selectedSellerId,
      pack: parsed.pack ? { ...base.pack, ...parsed.pack } : base.pack,
      quotes: Array.isArray(parsed.quotes) && parsed.quotes.length > 0 ? parsed.quotes : base.quotes,
      activeQuoteCode: parsed.activeQuoteCode ?? base.activeQuoteCode,
    }
  } catch {
    return base
  }
}

export function persistState(s: RakitState): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        cells: s.cells,
        sellers: s.sellers,
        selectedSellerId: s.selectedSellerId,
        pack: s.pack,
        quotes: s.quotes,
        activeQuoteCode: s.activeQuoteCode,
      }),
    )
  } catch {
    // Ignore storage quota errors
  }
}

export function generateQuoteCode(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  let out = 'RK-'
  for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)]
  return out
}

export function buildDemoQrisPayload(billId: string, amountIdr: number): QuotePayment {
  const cleanAmt = Math.max(1000, Math.round(amountIdr))
  return {
    billId,
    status: 'pending',
    amountIdr: cleanAmt,
    qrCode: `00020101021226660016ID.LIOSTECH.RAKIT01189360050300000898240210${billId.slice(0, 10)}0303UMI5204573253033605407${cleanAmt}5802ID5914LIOSRAKIT ID6007BANDUNG6304C9D4`,
    paymentUrl: `https://pay.liostech.id/q/${encodeURIComponent(billId)}`,
    expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
    paidAt: null,
  }
}

/** Optional live Worker API sync — falls back gracefully to local persistence when running pure Vite dev. */
export async function fetchBootstrapFromWorker(): Promise<{
  sellers: Seller[]
  customCells?: CellSpec[]
  quotes: QuoteRecord[]
  sessionSellerId?: string | null
  paymentMode?: 'live' | 'demo'
} | null> {
  try {
    const res = await fetch('/api/bootstrap', { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
    if (!res.ok) return null
    const ct = res.headers.get('content-type') || ''
    if (!ct.includes('application/json')) return null
    return (await res.json()) as {
      sellers: Seller[]
      customCells?: CellSpec[]
      quotes: QuoteRecord[]
      sessionSellerId?: string | null
      paymentMode?: 'live' | 'demo'
    }
  } catch {
    return null
  }
}

export async function fetchQuoteByCodeWorker(
  code: string,
): Promise<(QuoteRecord & { paymentMode?: 'live' | 'demo' }) | null> {
  try {
    const res = await fetch(`/api/quotes/${encodeURIComponent(code)}`, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    })
    if (!res.ok) return null
    const ct = res.headers.get('content-type') || ''
    if (!ct.includes('application/json')) return null
    return (await res.json()) as QuoteRecord & { paymentMode?: 'live' | 'demo' }
  } catch {
    return null
  }
}

export async function changePinWorker(
  currentPin: string,
  newPin: string,
): Promise<{ ok: boolean; error?: string; offline?: boolean }> {
  try {
    const res = await fetch('/api/auth/change-pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ currentPin, newPin }),
    })
    const ct = res.headers.get('content-type') || ''
    if (!ct.includes('application/json')) return { ok: false, offline: true }
    const data = (await res.json()) as { ok?: boolean; error?: string }
    if (!res.ok) return { ok: false, error: data.error || 'Gagal mengganti PIN.' }
    return { ok: true }
  } catch {
    return { ok: false, offline: true }
  }
}

export async function postCustomCellWorker(cell: CellSpec, stockQty: number): Promise<boolean> {
  try {
    const res = await fetch('/api/cells', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ cell, stockQty }),
    })
    return res.ok
  } catch {
    return false
  }
}

export async function confirmDeliveryWorker(
  code: string,
  payload: { rating: number; comment: string },
): Promise<QuoteRecord | null> {
  try {
    const res = await fetch(`/api/quotes/${encodeURIComponent(code)}/confirm-delivery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    })
    if (!res.ok) return null
    return (await res.json()) as QuoteRecord
  } catch {
    return null
  }
}

export async function testSellerNotifyWorker(
  sellerId: string,
): Promise<{ ok: boolean; channels?: string[]; errors?: string[]; error?: string; offline?: boolean }> {
  try {
    const res = await fetch(`/api/sellers/${encodeURIComponent(sellerId)}/test-notify`, {
      method: 'POST',
      credentials: 'same-origin',
    })
    const ct = res.headers.get('content-type') || ''
    if (!ct.includes('application/json')) return { ok: false, offline: true }
    const data = (await res.json()) as { ok?: boolean; channels?: string[]; errors?: string[]; error?: string }
    return { ok: Boolean(data.ok), channels: data.channels, errors: data.errors, error: data.error }
  } catch {
    return { ok: false, offline: true }
  }
}

export async function loginSellerWorker(
  sellerId: string,
  pin: string,
): Promise<{ ok: boolean; sellerId?: string; error?: string; offline?: boolean }> {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ sellerId, pin }),
    })
    const ct = res.headers.get('content-type') || ''
    if (!ct.includes('application/json')) return { ok: false, offline: true }
    const data = (await res.json()) as { ok?: boolean; sellerId?: string; error?: string }
    if (!res.ok) return { ok: false, error: data.error || 'PIN salah.' }
    return { ok: true, sellerId: data.sellerId ?? sellerId }
  } catch {
    return { ok: false, offline: true }
  }
}

export async function logoutSellerWorker(): Promise<void> {
  try {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
  } catch {
    // Ignore when offline
  }
}

export async function renewPaymentWorker(code: string): Promise<QuoteRecord | null> {
  try {
    const res = await fetch(`/api/quotes/${encodeURIComponent(code)}/renew-payment`, {
      method: 'POST',
      credentials: 'same-origin',
    })
    if (!res.ok) return null
    return (await res.json()) as QuoteRecord
  } catch {
    return null
  }
}

export async function uploadQcMediaWorker(
  code: string,
  file: File,
): Promise<{ ok: boolean; url?: string; error?: string; offline?: boolean }> {
  try {
    const fd = new FormData()
    fd.append('file', file)
    const res = await fetch(`/api/quotes/${encodeURIComponent(code)}/qc-media`, {
      method: 'POST',
      credentials: 'same-origin',
      body: fd,
    })
    const ct = res.headers.get('content-type') || ''
    if (!ct.includes('application/json')) return { ok: false, offline: true }
    const data = (await res.json()) as { ok?: boolean; url?: string; error?: string }
    if (!res.ok) return { ok: false, error: data.error || 'Gagal mengunggah bukti QC.' }
    return { ok: true, url: data.url }
  } catch {
    return { ok: false, offline: true }
  }
}

export async function postQuoteToWorker(quote: QuoteRecord): Promise<QuoteRecord | null> {
  try {
    const res = await fetch('/api/quotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(quote),
    })
    if (!res.ok) return null
    return (await res.json()) as QuoteRecord
  } catch {
    return null
  }
}

export async function postFixPriceToWorker(
  code: string,
  payload: { fixAmountIdr: number; shippingIdr: number; dealNote: string },
): Promise<QuoteRecord | null> {
  try {
    const res = await fetch(`/api/quotes/${encodeURIComponent(code)}/fix-price`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!res.ok) return null
    return (await res.json()) as QuoteRecord
  } catch {
    return null
  }
}

export async function patchSellerStockWorker(
  sellerId: string,
  payload: {
    cellId?: string
    stockQty?: number
    priceIdr?: number
    batchNote?: string
    serviceKind?: ServiceKind
    baseFeeIdr?: number
    perCellFeeIdr?: number
    leadTime?: string
    warranty?: string
    bmsBasePriceIdr?: number
    accessoriesPackIdr?: number
    payoutAccount?: SellerPayoutAccount | null
    notifyWebhookUrl?: string | null
    telegramChatId?: string | null
  },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/sellers/${encodeURIComponent(sellerId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    })
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      return { ok: false, error: data.error }
    }
    return { ok: true }
  } catch {
    return { ok: false }
  }
}

export async function postRegisterSellerWorker(seller: Seller, pin: string): Promise<Seller | null> {
  try {
    const res = await fetch('/api/sellers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ ...seller, pin }),
    })
    if (!res.ok) return null
    return (await res.json()) as Seller
  } catch {
    return null
  }
}

export async function postQuoteProgressWorker(
  code: string,
  payload: {
    status: QuoteRecord['status']
    trackingNumber?: string | null
    qcProofUrl?: string | null
    qcNote?: string | null
  },
): Promise<QuoteRecord | null> {
  try {
    const res = await fetch(`/api/quotes/${encodeURIComponent(code)}/progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!res.ok) return null
    return (await res.json()) as QuoteRecord
  } catch {
    return null
  }
}
