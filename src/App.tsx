import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CustomerBuilder } from './components/CustomerBuilder'
import { DealPaymentView } from './components/DealPaymentView'
import { McpCopilotDrawer } from './components/McpCopilotDrawer'
import { SellerDashboard, type SellerMetaPatch } from './components/SellerDashboard'
import { estimateSellerQuote } from './core/bom'
import { DEFAULT_CELLS } from './core/catalog'
import { evaluatePackElectrical } from './core/electrical'
import { buildPackLayout } from './core/layout'
import {
  buildDemoQrisPayload,
  changePinWorker,
  confirmDeliveryWorker,
  createInitialState,
  fetchBootstrapFromWorker,
  fetchQuoteByCodeWorker,
  generateQuoteCode,
  loginSellerWorker,
  logoutSellerWorker,
  patchSellerStockWorker,
  persistState,
  postCustomCellWorker,
  postFixPriceToWorker,
  postQuoteProgressWorker,
  postQuoteToWorker,
  postRegisterSellerWorker,
  renewPaymentWorker,
  testSellerNotifyWorker,
  uploadQcMediaWorker,
  type RakitState,
} from './core/store'
import type { CellSpec, PackConfig, QuoteRecord, Seller, ViewState } from './core/types'
import { connectLocalMcpRelay, createRakitMcpTools, mountClientSideMcp, type RelayStatus } from './mcp/webmcp'

type MainTab = 'customer' | 'deal' | 'seller'

function mergeCells(localCells: CellSpec[], remoteCustom: CellSpec[] = []): CellSpec[] {
  const byId = new Map<string, CellSpec>()
  for (const c of DEFAULT_CELLS) byId.set(c.id, c)
  for (const c of localCells) byId.set(c.id, c)
  for (const c of remoteCustom) byId.set(c.id, c)
  return [...byId.values()]
}

function mergeQuotes(localQuotes: QuoteRecord[], remoteQuotes: QuoteRecord[]): QuoteRecord[] {
  const byCode = new Map<string, QuoteRecord>()
  for (const q of localQuotes) byCode.set(q.code, q)
  for (const q of remoteQuotes) byCode.set(q.code, q)
  return [...byCode.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

function parseRoute(pathname: string, search: string): {
  tab: MainTab
  bengkelSlug?: string
  quoteCode?: string
} {
  const clean = pathname.replace(/\/+$/, '') || '/'
  const bengkelMatch = clean.match(/^\/bengkel\/([^/]+)$/)
  if (bengkelMatch) {
    return { tab: 'customer', bengkelSlug: decodeURIComponent(bengkelMatch[1]) }
  }
  const pesananMatch = clean.match(/^\/pesanan\/([^/]+)$/)
  if (pesananMatch) {
    return { tab: 'deal', quoteCode: decodeURIComponent(pesananMatch[1]) }
  }
  const q = new URLSearchParams(search).get('quote')
  if (q) return { tab: 'deal', quoteCode: q }
  return { tab: 'customer' }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Gagal membaca file'))
    reader.readAsDataURL(file)
  })
}

export function App() {
  const [state, setState] = useState<RakitState>(createInitialState)
  const [tab, setTab] = useState<MainTab>(() => parseRoute(window.location.pathname, window.location.search).tab)
  const [mcpOpen, setMcpOpen] = useState(false)
  const [relayEnabled, setRelayEnabled] = useState(false)
  const [relayStatus, setRelayStatus] = useState<RelayStatus>('disconnected')
  const [relayDetail, setRelayDetail] = useState<string | undefined>(undefined)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg)
    window.setTimeout(() => setToastMsg((curr) => (curr === msg ? null : curr)), 3200)
  }, [])

  const pushPath = useCallback((path: string) => {
    if (window.location.pathname !== path || window.location.search) {
      window.history.pushState({}, '', path)
    }
  }, [])

  const syncBootstrap = useCallback(async () => {
    const remote = await fetchBootstrapFromWorker()
    if (!remote) return null
    setState((prev) => ({
      ...prev,
      sellers: remote.sellers.length ? remote.sellers : prev.sellers,
      cells: mergeCells(prev.cells, remote.customCells),
      quotes: remote.quotes.length ? mergeQuotes(prev.quotes, remote.quotes) : prev.quotes,
      sessionSellerId: remote.sessionSellerId ?? null,
      paymentMode: remote.paymentMode ?? prev.paymentMode,
      apiConnected: true,
    }))
    return remote
  }, [])

  const pollQuoteByCode = useCallback(async (code: string) => {
    const remoteQuote = await fetchQuoteByCodeWorker(code)
    if (!remoteQuote) return
    const { paymentMode: pm, ...quote } = remoteQuote
    setState((prev) => {
      const exists = prev.quotes.some((q) => q.code === quote.code)
      return {
        ...prev,
        paymentMode: pm ?? prev.paymentMode,
        quotes: exists
          ? prev.quotes.map((q) => (q.code === quote.code ? quote : q))
          : [quote, ...prev.quotes],
      }
    })
  }, [])

  const applyRoute = useCallback(
    (pathname: string, search: string, sellersList?: Seller[]) => {
      const r = parseRoute(pathname, search)
      setTab(r.tab)
      if (r.bengkelSlug) {
        const list = sellersList ?? stateRef.current.sellers
        const found = list.find((s) => s.slug === r.bengkelSlug || s.id === r.bengkelSlug)
        if (found) {
          setState((prev) => ({ ...prev, selectedSellerId: found.id }))
        }
      }
      if (r.quoteCode) {
        const code = r.quoteCode
        setState((prev) => ({ ...prev, activeQuoteCode: code }))
        void pollQuoteByCode(code)
      }
    },
    [pollQuoteByCode],
  )

  useEffect(() => {
    persistState(state)
  }, [state])

  useEffect(() => {
    applyRoute(window.location.pathname, window.location.search)
    void syncBootstrap().then((remote) => {
      if (remote) applyRoute(window.location.pathname, window.location.search, remote.sellers)
    })
    const onPop = () => applyRoute(window.location.pathname, window.location.search)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [applyRoute, syncBootstrap])

  const selectedSeller = useMemo(
    () => state.sellers.find((s) => s.id === state.selectedSellerId) ?? state.sellers[0],
    [state.sellers, state.selectedSellerId],
  )
  const activeCell = useMemo(
    () => state.cells.find((c) => c.id === state.pack.cellId) ?? state.cells[0],
    [state.cells, state.pack.cellId],
  )
  const layout = useMemo(() => buildPackLayout(state.pack, activeCell), [state.pack, activeCell])
  const electrical = useMemo(
    () => evaluatePackElectrical(state.pack, activeCell, layout),
    [state.pack, activeCell, layout],
  )

  const navigateTab = useCallback(
    (next: MainTab) => {
      setTab(next)
      if (next === 'customer') {
        pushPath('/')
      } else if (next === 'deal') {
        const code = stateRef.current.activeQuoteCode || stateRef.current.quotes[0]?.code
        pushPath(code ? `/pesanan/${encodeURIComponent(code)}` : '/')
      } else {
        pushPath('/')
      }
    },
    [pushPath],
  )

  const updatePack = useCallback((patch: Partial<PackConfig>) => {
    setState((prev) => ({ ...prev, pack: { ...prev.pack, ...patch } }))
  }, [])

  const updateView = useCallback((patch: Partial<ViewState>) => {
    setState((prev) => ({ ...prev, view: { ...prev.view, ...patch } }))
  }, [])

  const selectSeller = useCallback(
    (sellerId: string) => {
      setState((prev) => ({ ...prev, selectedSellerId: sellerId }))
      const found = stateRef.current.sellers.find((s) => s.id === sellerId)
      if (found && window.location.pathname.startsWith('/bengkel/')) {
        pushPath(`/bengkel/${encodeURIComponent(found.slug)}`)
      }
    },
    [pushPath],
  )

  const loginSeller = useCallback(
    async (sellerId: string, pin: string): Promise<{ ok: boolean; error?: string }> => {
      const res = await loginSellerWorker(sellerId, pin)
      if (res.offline) {
        if (pin.trim() !== '1234' && pin.trim().length < 4) {
          return { ok: false, error: 'PIN salah. (Mode lokal: gunakan 1234)' }
        }
        setState((prev) => ({ ...prev, sessionSellerId: sellerId }))
        showToast('Masuk Dashboard Bengkel (mode lokal).')
        return { ok: true }
      }
      if (!res.ok) return { ok: false, error: res.error || 'PIN bengkel salah.' }
      setState((prev) => ({ ...prev, sessionSellerId: res.sellerId ?? sellerId }))
      // Re-bootstrap so the logged-in seller receives their isolated quotes & private settings
      await syncBootstrap()
      showToast('Berhasil masuk ke Dashboard Bengkel.')
      return { ok: true }
    },
    [showToast, syncBootstrap],
  )

  const logoutSeller = useCallback(async () => {
    await logoutSellerWorker()
    setState((prev) => ({ ...prev, sessionSellerId: null }))
    showToast('Keluar dari sesi bengkel.')
  }, [showToast])

  const changePin = useCallback(
    async (currentPin: string, newPin: string): Promise<{ ok: boolean; error?: string }> => {
      const res = await changePinWorker(currentPin, newPin)
      if (res.offline) {
        if (newPin.trim().length < 4) return { ok: false, error: 'PIN baru minimal 4 karakter.' }
        showToast('PIN diperbarui (mode lokal).')
        return { ok: true }
      }
      if (!res.ok) return { ok: false, error: res.error }
      showToast('PIN bengkel berhasil diperbarui di D1.')
      return { ok: true }
    },
    [showToast],
  )

  const updateSellerStock = useCallback(
    (sellerId: string, cellId: string, stockQty: number, priceIdr: number, batchNote?: string) => {
      setState((prev) => ({
        ...prev,
        sellers: prev.sellers.map((s) =>
          s.id !== sellerId
            ? s
            : {
                ...s,
                stock: {
                  ...s.stock,
                  [cellId]: {
                    cellId,
                    stockQty,
                    priceIdr,
                    batchNote: batchNote ?? s.stock[cellId]?.batchNote ?? 'Update stok bengkel',
                  },
                },
              },
        ),
      }))
      void patchSellerStockWorker(sellerId, { cellId, stockQty, priceIdr, batchNote })
    },
    [],
  )

  const updateSellerMeta = useCallback(
    async (sellerId: string, patch: SellerMetaPatch): Promise<{ ok: boolean; error?: string }> => {
      setState((prev) => ({
        ...prev,
        sellers: prev.sellers.map((s) => {
          if (s.id !== sellerId) return s
          return {
            ...s,
            leadTime: patch.leadTime ?? s.leadTime,
            warranty: patch.warranty ?? s.warranty,
            bmsBasePriceIdr: patch.bmsBasePriceIdr ?? s.bmsBasePriceIdr,
            accessoriesPackIdr: patch.accessoriesPackIdr ?? s.accessoriesPackIdr,
            payoutAccount: patch.payoutAccount !== undefined ? patch.payoutAccount : s.payoutAccount,
            notifyWebhookUrl: patch.notifyWebhookUrl !== undefined ? patch.notifyWebhookUrl : s.notifyWebhookUrl,
            telegramChatId: patch.telegramChatId !== undefined ? patch.telegramChatId : s.telegramChatId,
            services: patch.serviceKind
              ? s.services.map((svc) =>
                  svc.kind === patch.serviceKind
                    ? {
                        ...svc,
                        baseFeeIdr: patch.baseFeeIdr ?? svc.baseFeeIdr,
                        perCellFeeIdr: patch.perCellFeeIdr ?? svc.perCellFeeIdr,
                      }
                    : svc,
                )
              : s.services,
          }
        }),
      }))
      return await patchSellerStockWorker(sellerId, patch)
    },
    [],
  )

  const testSellerNotify = useCallback(async (sellerId: string) => {
    const res = await testSellerNotifyWorker(sellerId)
    if (res.offline) return { ok: false, error: 'Tes notifikasi hanya berjalan saat terhubung ke Cloudflare Worker.' }
    return res
  }, [])

  const addCustomCell = useCallback(
    async (cell: CellSpec, stockQty: number, sellerId: string) => {
      setState((prev) => ({
        ...prev,
        cells: mergeCells(prev.cells, [cell]),
        sellers: prev.sellers.map((s) =>
          s.id !== sellerId
            ? s
            : {
                ...s,
                stock: {
                  ...s.stock,
                  [cell.id]: { cellId: cell.id, stockQty, priceIdr: cell.defaultPriceIdr, batchNote: 'Sel custom bengkel' },
                },
              },
        ),
      }))
      await postCustomCellWorker(cell, stockQty)
      showToast(`Sel custom ${cell.shortName} disimpan ke D1 & stok bengkel!`)
    },
    [showToast],
  )

  const submitQuote = useCallback(
    (customer: { name: string; whatsapp: string; note: string }): string => {
      const s = stateRef.current
      const seller = s.sellers.find((x) => x.id === s.selectedSellerId) ?? s.sellers[0]
      const cell = s.cells.find((x) => x.id === s.pack.cellId) ?? s.cells[0]
      const l = buildPackLayout(s.pack, cell)
      const e = evaluatePackElectrical(s.pack, cell, l)
      const est = estimateSellerQuote(seller, s.pack, cell, l, e)
      const code = generateQuoteCode()
      const now = new Date().toISOString()
      const record: QuoteRecord = {
        code,
        createdAt: now,
        updatedAt: now,
        status: 'negotiating_wa',
        sellerId: seller.id,
        sellerName: seller.name,
        sellerWhatsapp: seller.whatsapp,
        customerName: customer.name,
        customerWhatsapp: customer.whatsapp,
        customerNote: customer.note,
        pack: { ...s.pack },
        cellSnapshot: cell,
        estimatedTotalIdr: est.totalIdr,
        fixAmountIdr: null,
        shippingIdr: null,
        dealNote: null,
        trackingNumber: null,
        qcProofUrl: null,
        qcNote: null,
        payment: null,
      }
      setState((prev) => ({
        ...prev,
        quotes: [record, ...prev.quotes],
        activeQuoteCode: code,
      }))
      setTab('deal')
      pushPath(`/pesanan/${encodeURIComponent(code)}`)
      void postQuoteToWorker(record)
      return code
    },
    [pushPath],
  )

  const sendFixPrice = useCallback(
    (code: string, fixAmountIdr: number, shippingIdr: number, dealNote: string) => {
      const now = new Date().toISOString()
      const billId = `RK${code.replace(/[^A-Z0-9]/g, '')}-1`
      const payment = buildDemoQrisPayload(billId, fixAmountIdr + shippingIdr)
      setState((prev) => ({
        ...prev,
        quotes: prev.quotes.map((q) =>
          q.code !== code
            ? q
            : {
                ...q,
                status: 'fix_price_ready',
                fixAmountIdr,
                shippingIdr,
                dealNote,
                updatedAt: now,
                payment,
              },
        ),
        activeQuoteCode: code,
      }))
      setTab('deal')
      pushPath(`/pesanan/${encodeURIComponent(code)}`)
      showToast(`Nota Nilai Fix #${code} diterbitkan beserta QRIS!`)
      void postFixPriceToWorker(code, { fixAmountIdr, shippingIdr, dealNote }).then((updated) => {
        if (!updated) return
        setState((prev) => ({
          ...prev,
          quotes: prev.quotes.map((q) => (q.code === updated.code ? updated : q)),
        }))
      })
    },
    [pushPath, showToast],
  )

  const renewPayment = useCallback(
    async (code: string) => {
      const updated = await renewPaymentWorker(code)
      if (updated) {
        setState((prev) => ({
          ...prev,
          quotes: prev.quotes.map((q) => (q.code === updated.code ? updated : q)),
        }))
        showToast(`QRIS baru diterbitkan (${updated.payment?.billId}).`)
        return
      }
      const now = new Date().toISOString()
      setState((prev) => ({
        ...prev,
        quotes: prev.quotes.map((q) => {
          if (q.code !== code) return q
          const total = (q.fixAmountIdr ?? q.estimatedTotalIdr) + (q.shippingIdr ?? 0)
          const nextBill = `RK${code.replace(/[^A-Z0-9]/g, '')}-${Math.floor(Date.now() / 1000) % 99}`
          return { ...q, updatedAt: now, payment: buildDemoQrisPayload(nextBill, total) }
        }),
      }))
      showToast('QRIS baru diterbitkan (mode lokal).')
    },
    [showToast],
  )

  const confirmDelivery = useCallback(
    async (code: string, rating: number, comment: string) => {
      const updated = await confirmDeliveryWorker(code, { rating, comment })
      const now = new Date().toISOString()
      setState((prev) => ({
        ...prev,
        quotes: prev.quotes.map((q) =>
          q.code !== code
            ? q
            : updated ?? {
                ...q,
                status: 'completed',
                completedAt: now,
                reviewRating: rating,
                reviewComment: comment,
                updatedAt: now,
              },
        ),
      }))
      if (updated) void syncBootstrap()
      showToast(`Escrow #${code} selesai! Terima kasih atas ulasan ★${rating}/5.`)
    },
    [showToast, syncBootstrap],
  )

  const registerSeller = useCallback(
    async (payload: {
      name: string
      city: string
      whatsapp: string
      leadTime: string
      perCellFeeIdr: number
      pin: string
    }): Promise<string> => {
      const slug = payload.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'bengkel'
      const id = `${slug}-${Date.now().toString(36)}`
      const stock: Seller['stock'] = {}
      for (const c of stateRef.current.cells) {
        stock[c.id] = { cellId: c.id, stockQty: 80, priceIdr: c.defaultPriceIdr, batchNote: 'Ready bengkel baru' }
      }
      const seller: Seller = {
        id,
        slug,
        name: payload.name,
        city: payload.city,
        whatsapp: payload.whatsapp,
        rating: 5.0,
        completedPacks: 0,
        leadTime: payload.leadTime,
        warranty: 'Garansi rakit 1 bulan',
        verified: false,
        bmsBasePriceIdr: 300000,
        accessoriesPackIdr: 120000,
        holderPairPriceIdr: 1100,
        nickelPriceMultiplier: 1.0,
        services: [
          { kind: 'new_pack', enabled: true, label: 'Rakit Baru', baseFeeIdr: 55000, perCellFeeIdr: payload.perCellFeeIdr },
          { kind: 'repack', enabled: true, label: 'Repack', baseFeeIdr: 75000, perCellFeeIdr: payload.perCellFeeIdr + 500 },
          { kind: 'bms_service', enabled: true, label: 'Servis BMS', baseFeeIdr: 85000, perCellFeeIdr: 0 },
          { kind: 'qc_test', enabled: true, label: 'Tes Kapasitas & IR', baseFeeIdr: 45000, perCellFeeIdr: 1000 },
        ],
        stock,
      }
      setState((prev) => ({
        ...prev,
        sellers: [seller, ...prev.sellers],
        selectedSellerId: id,
        sessionSellerId: id,
      }))
      showToast(`Bengkel ${seller.name} terdaftar & login aktif!`)
      await postRegisterSellerWorker(seller, payload.pin)
      return id
    },
    [showToast],
  )

  const uploadQcMedia = useCallback(
    async (code: string, file: File): Promise<{ ok: boolean; url?: string; error?: string }> => {
      const res = await uploadQcMediaWorker(code, file)
      if (res.offline) {
        const dataUrl = await readFileAsDataUrl(file)
        setState((prev) => ({
          ...prev,
          quotes: prev.quotes.map((q) => (q.code === code ? { ...q, qcProofUrl: dataUrl } : q)),
        }))
        showToast('Bukti QC disimpan lokal (mode Vite dev).')
        return { ok: true, url: dataUrl }
      }
      if (!res.ok || !res.url) return { ok: false, error: res.error || 'Gagal mengunggah ke R2.' }
      setState((prev) => ({
        ...prev,
        quotes: prev.quotes.map((q) => (q.code === code ? { ...q, qcProofUrl: res.url } : q)),
      }))
      showToast('Bukti QC berhasil diunggah ke Cloudflare R2!')
      return { ok: true, url: res.url }
    },
    [showToast],
  )

  const updateQuoteProgress = useCallback(
    (code: string, patch: { status: QuoteRecord['status']; trackingNumber?: string; qcProofUrl?: string; qcNote?: string }) => {
      const now = new Date().toISOString()
      setState((prev) => ({
        ...prev,
        quotes: prev.quotes.map((q) =>
          q.code !== code
            ? q
            : {
                ...q,
                status: patch.status,
                trackingNumber: patch.trackingNumber ?? q.trackingNumber,
                qcProofUrl: patch.qcProofUrl ?? q.qcProofUrl,
                qcNote: patch.qcNote ?? q.qcNote,
                updatedAt: now,
              },
        ),
        activeQuoteCode: code,
      }))
      setTab('deal')
      pushPath(`/pesanan/${encodeURIComponent(code)}`)
      showToast(`Progres #${code} diperbarui ke ${patch.status === 'shipped' ? 'Dikirim' : 'Lolos Tes QC'}!`)
      void postQuoteProgressWorker(code, patch)
    },
    [pushPath, showToast],
  )

  const markQuotePaid = useCallback(
    (code: string) => {
      const now = new Date().toISOString()
      setState((prev) => ({
        ...prev,
        quotes: prev.quotes.map((q) =>
          q.code !== code
            ? q
            : {
                ...q,
                status: 'paid_building',
                updatedAt: now,
                payment: q.payment ? { ...q.payment, status: 'paid', paidAt: now } : null,
              },
        ),
      }))
      showToast(`Pembayaran #${code} diterima! Dana diamankan perantara Rakit.`)
    },
    [showToast],
  )

  const logMcpCall = useCallback((tool: string, args: Record<string, unknown>, summary: string) => {
    const time = new Date().toTimeString().slice(0, 8)
    setState((prev) => ({
      ...prev,
      mcpLog: [{ id: `${Date.now()}-${Math.random()}`, timestamp: time, tool, args, summary }, ...prev.mcpLog].slice(0, 30),
    }))
  }, [])

  const mcpTools = useMemo(
    () =>
      createRakitMcpTools({
        getState: () => stateRef.current,
        updatePack,
        updateView,
        selectSeller,
        updateSellerStock,
        setQuoteFixPrice: sendFixPrice,
        logCall: logMcpCall,
      }),
    [updatePack, updateView, selectSeller, updateSellerStock, sendFixPrice, logMcpCall],
  )
  const mcpToolsRef = useRef(mcpTools)
  mcpToolsRef.current = mcpTools

  useEffect(() => mountClientSideMcp(mcpTools), [mcpTools])

  useEffect(() => {
    if (!relayEnabled) {
      setRelayStatus('disconnected')
      setRelayDetail(undefined)
      return
    }
    return connectLocalMcpRelay(
      () => mcpToolsRef.current,
      (status, detail) => {
        setRelayStatus(status)
        setRelayDetail(detail)
      },
    )
  }, [relayEnabled])

  const activeQuote =
    state.quotes.find((q) => q.code === state.activeQuoteCode) ?? state.quotes[0] ?? null
  const stampText =
    tab === 'customer'
      ? 'PERANTARA HOBI'
      : tab === 'deal'
        ? activeQuote?.status === 'completed'
          ? 'SELESAI'
          : activeQuote?.status === 'paid_building' || activeQuote?.status === 'qc_testing' || activeQuote?.status === 'shipped'
            ? 'LUNAS'
            : 'TAGIHAN FIX'
        : 'DASHBOARD BENGKEL'

  return (
    <div className="desk-shell">
      <header className="desk-top">
        <div className="desk-top-l">
          <a
            href="/"
            className="brand-host"
            onClick={(e) => {
              e.preventDefault()
              navigateTab('customer')
            }}
          >
            <span className="brand-mark">R</span>
            <span>Rakit</span>
          </a>
          <a href="https://liostech.id" target="_blank" rel="noreferrer" className="parent-link">
            ← liostech.id
          </a>
        </div>

        <nav className="desk-nav" aria-label="Menu utama">
          <button type="button" className={`dtab ${tab === 'customer' ? 'active' : ''}`} onClick={() => navigateTab('customer')}>
            Rakit &amp; Quote
          </button>
          <button type="button" className={`dtab ${tab === 'deal' ? 'active' : ''}`} onClick={() => navigateTab('deal')}>
            Deal &amp; Bayar
            {activeQuote?.status === 'fix_price_ready' && <span className="pip" />}
          </button>
          <button type="button" className={`dtab ${tab === 'seller' ? 'active' : ''}`} onClick={() => navigateTab('seller')}>
            Dashboard Seller
          </button>
        </nav>

        <button
          type="button"
          className={`mcp-trigger ${mcpOpen ? 'active' : ''}`}
          onClick={() => setMcpOpen((v) => !v)}
        >
          <span className="mcp-dot" />
          WebMCP · {mcpTools.length} tools
        </button>
      </header>

      <main className="nota-wrap">
        <article className="nota">
          <div className="lh">
            <div className="lh-l">
              <h1 className="lh-title">LIOSRAKIT · NOTA KONTAN</h1>
              <span className="lh-sub">Perantara rakit, repack &amp; servis baterai penghobi</span>
            </div>
            <div className={`stamp ${stampText === 'LUNAS' || stampText === 'SELESAI' ? 'ok' : ''}`}>{stampText}</div>
          </div>

          {tab === 'customer' && (
            <CustomerBuilder
              cells={state.cells}
              sellers={state.sellers}
              selectedSeller={selectedSeller}
              pack={state.pack}
              cell={activeCell}
              layout={layout}
              electrical={electrical}
              view={state.view}
              onUpdatePack={updatePack}
              onUpdateView={updateView}
              onSelectSeller={selectSeller}
              onSubmitQuote={submitQuote}
              onOpenMcp={() => setMcpOpen(true)}
              onToast={showToast}
            />
          )}

          {tab === 'deal' && (
            <DealPaymentView
              quotes={state.quotes}
              activeQuote={activeQuote}
              paymentMode={state.paymentMode}
              onSelectQuote={(code) => {
                setState((prev) => ({ ...prev, activeQuoteCode: code }))
                pushPath(`/pesanan/${encodeURIComponent(code)}`)
              }}
              onPollQuote={pollQuoteByCode}
              onMarkPaid={markQuotePaid}
              onRenewPayment={renewPayment}
              onConfirmDelivery={confirmDelivery}
              onGoToSeller={() => navigateTab('seller')}
              onToast={showToast}
            />
          )}

          {tab === 'seller' && (
            <SellerDashboard
              sellers={state.sellers}
              cells={state.cells}
              quotes={state.quotes}
              sessionSellerId={state.sessionSellerId}
              onLoginSeller={loginSeller}
              onLogoutSeller={logoutSeller}
              onChangePin={changePin}
              onUpdateStock={updateSellerStock}
              onUpdateSellerMeta={updateSellerMeta}
              onTestNotify={testSellerNotify}
              onAddCustomCell={addCustomCell}
              onRegisterSeller={registerSeller}
              onSendFixPrice={sendFixPrice}
              onUploadQcMedia={uploadQcMedia}
              onUpdateQuoteProgress={updateQuoteProgress}
            />
          )}

          {mcpOpen && (
            <McpCopilotDrawer
              tools={mcpTools}
              log={state.mcpLog}
              relayEnabled={relayEnabled}
              relayStatus={relayStatus}
              relayDetail={relayDetail}
              onToggleRelay={() => setRelayEnabled((v) => !v)}
              onClose={() => setMcpOpen(false)}
            />
          )}
        </article>
      </main>

      <footer className="desk-foot">
        <span>
          <strong>LiosRakit</strong> · Bagian dari ekosistem <strong>liostech.id</strong> (bersama{' '}
          <a href="https://print.liostech.id" target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>
            LiosPrint
          </a>
          )
        </span>
        <span className="typed">
          {state.apiConnected ? `Worker D1 + R2 Terhubung (${state.paymentMode.toUpperCase()})` : 'Mode Lokal + Siap Deploy Cloudflare D1/R2'}
        </span>
      </footer>

      {toastMsg && <div className="toast">{toastMsg}</div>}
    </div>
  )
}
