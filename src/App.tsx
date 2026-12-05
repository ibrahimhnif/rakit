import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CustomerBuilder } from './components/CustomerBuilder'
import { DealPaymentView } from './components/DealPaymentView'
import { McpCopilotDrawer } from './components/McpCopilotDrawer'
import { SellerDashboard } from './components/SellerDashboard'
import { estimateSellerQuote } from './core/bom'
import { evaluatePackElectrical } from './core/electrical'
import { buildPackLayout } from './core/layout'
import {
  buildDemoQrisPayload,
  createInitialState,
  fetchBootstrapFromWorker,
  generateQuoteCode,
  patchSellerStockWorker,
  persistState,
  postFixPriceToWorker,
  postQuoteProgressWorker,
  postQuoteToWorker,
  postRegisterSellerWorker,
  type RakitState,
} from './core/store'
import type { CellSpec, PackConfig, QuoteRecord, Seller, ServiceKind, ViewState } from './core/types'
import { createRakitMcpTools, mountClientSideMcp } from './mcp/webmcp'

type MainTab = 'customer' | 'deal' | 'seller'

export function App() {
  const [state, setState] = useState<RakitState>(createInitialState)
  const [tab, setTab] = useState<MainTab>('customer')
  const [mcpOpen, setMcpOpen] = useState(false)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg)
    window.setTimeout(() => setToastMsg((curr) => (curr === msg ? null : curr)), 2800)
  }, [])

  // Persist local state & attempt optional Cloudflare Worker bootstrap
  useEffect(() => {
    persistState(state)
  }, [state])

  useEffect(() => {
    void fetchBootstrapFromWorker().then((remote) => {
      if (!remote) return
      setState((prev) => ({
        ...prev,
        sellers: remote.sellers.length ? remote.sellers : prev.sellers,
        quotes: remote.quotes.length ? remote.quotes : prev.quotes,
        apiConnected: true,
      }))
    })
  }, [])

  // URL ?quote=RK-XXXX opens Deal & Bayar directly
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('quote')
    if (q) {
      setState((prev) => ({ ...prev, activeQuoteCode: q }))
      setTab('deal')
    }
  }, [])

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

  const updatePack = useCallback((patch: Partial<PackConfig>) => {
    setState((prev) => ({ ...prev, pack: { ...prev.pack, ...patch } }))
  }, [])

  const updateView = useCallback((patch: Partial<ViewState>) => {
    setState((prev) => ({ ...prev, view: { ...prev.view, ...patch } }))
  }, [])

  const selectSeller = useCallback((sellerId: string) => {
    setState((prev) => ({ ...prev, selectedSellerId: sellerId }))
  }, [])

  const updateSellerStock = useCallback((sellerId: string, cellId: string, stockQty: number, priceIdr: number) => {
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
                  batchNote: s.stock[cellId]?.batchNote || 'Update stok bengkel',
                },
              },
            },
      ),
    }))
    void patchSellerStockWorker(sellerId, { cellId, stockQty, priceIdr })
  }, [])

  const updateSellerMeta = useCallback(
    (sellerId: string, patch: { leadTime?: string; perCellFeeIdr?: number; serviceKind?: ServiceKind }) => {
      setState((prev) => ({
        ...prev,
        sellers: prev.sellers.map((s) => {
          if (s.id !== sellerId) return s
          return {
            ...s,
            leadTime: patch.leadTime ?? s.leadTime,
            services:
              patch.serviceKind && typeof patch.perCellFeeIdr === 'number'
                ? s.services.map((svc) =>
                    svc.kind === patch.serviceKind ? { ...svc, perCellFeeIdr: patch.perCellFeeIdr! } : svc,
                  )
                : s.services,
          }
        }),
      }))
      void patchSellerStockWorker(sellerId, patch)
    },
    [],
  )

  const addCustomCell = useCallback((cell: CellSpec, stockQty: number, sellerId: string) => {
    setState((prev) => ({
      ...prev,
      cells: [...prev.cells, cell],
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
    showToast(`Sel ${cell.shortName} ditambahkan ke katalog & stok bengkel.`)
  }, [showToast])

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
        payment: null,
      }
      setState((prev) => ({
        ...prev,
        quotes: [record, ...prev.quotes],
        activeQuoteCode: code,
      }))
      setTab('deal')
      void postQuoteToWorker(record)
      return code
    },
    [],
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
      showToast(`Nota Nilai Fix #${code} diterbitkan beserta QRIS!`)
      void postFixPriceToWorker(code, { fixAmountIdr, shippingIdr, dealNote })
    },
    [showToast],
  )

  const registerSeller = useCallback(
    (payload: { name: string; city: string; whatsapp: string; leadTime: string; perCellFeeIdr: number }): string => {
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
      setState((prev) => ({ ...prev, sellers: [seller, ...prev.sellers], selectedSellerId: id }))
      showToast(`Bengkel ${seller.name} terdaftar & aktif di LiosRakit!`)
      void postRegisterSellerWorker(seller)
      return id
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
      showToast(`Progres #${code} diperbarui ke ${patch.status === 'shipped' ? 'Dikirim' : 'Lolos Tes QC'}!`)
      void postQuoteProgressWorker(code, patch)
    },
    [showToast],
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

  // Mount Client-Side WebMCP + window.__RAKIT_MCP__ + postMessage JSON-RPC bridge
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

  useEffect(() => mountClientSideMcp(mcpTools), [mcpTools])

  const activeQuote =
    state.quotes.find((q) => q.code === state.activeQuoteCode) ?? state.quotes[0] ?? null
  const stampText =
    tab === 'customer'
      ? 'PERANTARA HOBI'
      : tab === 'deal'
        ? activeQuote?.status === 'paid_building'
          ? 'LUNAS'
          : 'TAGIHAN FIX'
        : 'DASHBOARD BENGKEL'

  return (
    <div className="desk-shell">
      <header className="desk-top">
        <div className="desk-top-l">
          <a href="/" className="brand-host" onClick={(e) => { e.preventDefault(); setTab('customer') }}>
            <span className="brand-mark">R</span>
            <span>Rakit</span>
          </a>
          <a href="https://liostech.id" target="_blank" rel="noreferrer" className="parent-link">
            ← liostech.id
          </a>
        </div>

        <nav className="desk-nav" aria-label="Menu utama">
          <button type="button" className={`dtab ${tab === 'customer' ? 'active' : ''}`} onClick={() => setTab('customer')}>
            Rakit &amp; Quote
          </button>
          <button type="button" className={`dtab ${tab === 'deal' ? 'active' : ''}`} onClick={() => setTab('deal')}>
            Deal &amp; Bayar
            {activeQuote?.status === 'fix_price_ready' && <span className="pip" />}
          </button>
          <button type="button" className={`dtab ${tab === 'seller' ? 'active' : ''}`} onClick={() => setTab('seller')}>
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
            <div className={`stamp ${stampText === 'LUNAS' ? 'ok' : ''}`}>{stampText}</div>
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
              onSelectQuote={(code) => setState((prev) => ({ ...prev, activeQuoteCode: code }))}
              onMarkPaid={markQuotePaid}
              onGoToSeller={() => setTab('seller')}
            />
          )}

          {tab === 'seller' && (
            <SellerDashboard
              sellers={state.sellers}
              cells={state.cells}
              quotes={state.quotes}
              onUpdateStock={updateSellerStock}
              onUpdateSellerMeta={updateSellerMeta}
              onAddCustomCell={addCustomCell}
              onRegisterSeller={registerSeller}
              onSendFixPrice={sendFixPrice}
              onUpdateQuoteProgress={updateQuoteProgress}
            />
          )}

          {mcpOpen && <McpCopilotDrawer tools={mcpTools} log={state.mcpLog} onClose={() => setMcpOpen(false)} />}
        </article>
      </main>

      <footer className="desk-foot">
        <span>
          <strong>LiosRakit</strong> · Bagian dari ekosistem <strong>liostech.id</strong> (bersama LiosPrint)
        </span>
        <span className="typed">
          {state.apiConnected ? 'Worker D1 Terhubung' : 'Mode Lokal + Siap Deploy Cloudflare D1'}
        </span>
      </footer>

      {toastMsg && <div className="toast">{toastMsg}</div>}
    </div>
  )
}
