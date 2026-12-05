import { estimateSellerQuote, formatIdr } from '../core/bom'
import { evaluatePackElectrical, recommendNickelSpec, solveTopologyFromTarget } from '../core/electrical'
import { buildPackLayout } from '../core/layout'
import type { RakitState } from '../core/store'
import type { BmsModelId, BmsMount, CellSpec, ConnectorKind, LayoutMode, NickelSpecId, PackConfig, ServiceKind, ViewState } from '../core/types'

export interface McpToolSpec {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  execute: (args: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>
}

export interface RakitMcpController {
  getState: () => RakitState
  updatePack: (patch: Partial<PackConfig>) => void
  updateView: (patch: Partial<ViewState>) => void
  selectSeller: (sellerId: string) => void
  updateSellerStock: (sellerId: string, cellId: string, stockQty: number, priceIdr: number) => void
  setQuoteFixPrice: (code: string, fixAmountIdr: number, shippingIdr: number, dealNote: string) => void
  logCall: (tool: string, args: Record<string, unknown>, summary: string) => void
}

interface NavigatorWithModelContext extends Navigator {
  modelContext?: {
    registerTool: (tool: {
      name: string
      description: string
      inputSchema: Record<string, unknown>
      execute: (args: Record<string, unknown>) => Promise<unknown> | unknown
    }) => void
    unregisterTool?: (name: string) => void
  }
}

export function createRakitMcpTools(ctrl: RakitMcpController): McpToolSpec[] {
  const resolveCell = (cells: CellSpec[], cellId?: string): CellSpec => {
    if (!cellId) return cells[0]
    const q = cellId.toLowerCase()
    return (
      cells.find((c) => c.id.toLowerCase() === q) ||
      cells.find((c) => c.name.toLowerCase().includes(q) || c.formFactor.toLowerCase() === q) ||
      cells[0]
    )
  }

  return [
    {
      name: 'get_pack_state',
      description: 'Baca konfigurasi pack 3D saat ini, kelistrikan, cek keamanan, dimensi, dan estimasi dari semua seller.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => {
        const s = ctrl.getState()
        const cell = resolveCell(s.cells, s.pack.cellId)
        const layout = buildPackLayout(s.pack, cell)
        const electrical = evaluatePackElectrical(s.pack, cell, layout)
        const sellerQuotes = s.sellers.map((sel) => estimateSellerQuote(sel, s.pack, cell, layout, electrical))
        const result = { pack: s.pack, cell, electrical, dimensionsMm: { w: layout.widthMm, d: layout.depthMm, h: layout.heightMm }, sellerQuotes }
        ctrl.logCall('get_pack_state', {}, `${s.pack.series}S${s.pack.parallel}P ${cell.shortName} (${electrical.energyWh}Wh)`)
        return result
      },
    },
    {
      name: 'configure_target',
      description: 'Susun ulang pack baterai berdasarkan target Voltase, kapasitas Ah, arus kontinu, tipe sel, dan layanan.',
      inputSchema: {
        type: 'object',
        properties: {
          targetVoltage: { type: 'number', description: 'Target tegangan nominal dalam Volt (mis. 12, 36, 48, 72)' },
          targetAh: { type: 'number', description: 'Target kapasitas dalam Ah (mis. 10, 15, 20)' },
          targetAmps: { type: 'number', description: 'Target arus kontinu dalam Ampere (mis. 30, 40, 60)' },
          cellQuery: { type: 'string', description: 'ID atau kata kunci sel (mis. p42a, 50e, 35e, 32700, prismatic)' },
          service: { type: 'string', enum: ['new_pack', 'repack', 'bms_service', 'qc_test'] },
          autoPickSeller: { type: 'boolean', description: 'Otomatis pilih bengkel termurah yang stoknya cukup' },
        },
      },
      execute: (args) => {
        const s = ctrl.getState()
        const cell = args.cellQuery ? resolveCell(s.cells, String(args.cellQuery)) : resolveCell(s.cells, s.pack.cellId)
        const targetV = typeof args.targetVoltage === 'number' ? args.targetVoltage : s.pack.series * cell.nominalVoltage
        const targetAh = typeof args.targetAh === 'number' ? args.targetAh : (s.pack.parallel * cell.capacityMah) / 1000
        const { series, parallel } = solveTopologyFromTarget(targetV, targetAh, cell)
        const targetAmps = typeof args.targetAmps === 'number' ? args.targetAmps : s.pack.bmsAmps
        const nickelSpecId = recommendNickelSpec(targetAmps)
        const patch: Partial<PackConfig> = {
          series,
          parallel,
          cellId: cell.id,
          bmsAmps: Math.max(15, Math.min(120, Math.round(targetAmps))),
          nickelSpecId,
          disabledSlots: [],
          ...(typeof args.service === 'string' ? { service: args.service as ServiceKind } : {}),
        }
        ctrl.updatePack(patch)
        const nextPack = { ...s.pack, ...patch }
        const layout = buildPackLayout(nextPack, cell)
        const electrical = evaluatePackElectrical(nextPack, cell, layout)
        let picked = s.selectedSellerId
        if (args.autoPickSeller !== false) {
          const ranked = s.sellers
            .map((sel) => estimateSellerQuote(sel, nextPack, cell, layout, electrical))
            .sort((a, b) => Number(b.stockEnough) - Number(a.stockEnough) || a.totalIdr - b.totalIdr)
          if (ranked[0]) {
            picked = ranked[0].sellerId
            ctrl.selectSeller(picked)
          }
        }
        const bestSeller = s.sellers.find((sel) => sel.id === picked) ?? s.sellers[0]
        const est = estimateSellerQuote(bestSeller, nextPack, cell, layout, electrical)
        const summary = `${series}S${parallel}P ${cell.shortName} · ${electrical.nominalVoltage}V ${electrical.capacityAh}Ah · ${bestSeller.name} (${formatIdr(est.totalIdr)})`
        ctrl.logCall('configure_target', args, summary)
        return { ok: true, topology: `${series}S${parallel}P`, electrical, seller: bestSeller.name, estimateIdr: est.totalIdr }
      },
    },
    {
      name: 'set_topology',
      description: 'Atur langsung jumlah Series, Parallel, Layer, Layout (hex/grid), dan pemakaian holder ABS.',
      inputSchema: {
        type: 'object',
        properties: {
          series: { type: 'number' },
          parallel: { type: 'number' },
          layers: { type: 'number' },
          layout: { type: 'string', enum: ['hex', 'grid'] },
          useHolders: { type: 'boolean' },
        },
      },
      execute: (args) => {
        const patch: Partial<PackConfig> = { disabledSlots: [] }
        if (typeof args.series === 'number') patch.series = Math.max(1, Math.min(24, Math.round(args.series)))
        if (typeof args.parallel === 'number') patch.parallel = Math.max(1, Math.min(12, Math.round(args.parallel)))
        if (typeof args.layers === 'number') patch.layers = Math.max(1, Math.min(3, Math.round(args.layers)))
        if (args.layout === 'hex' || args.layout === 'grid') patch.layout = args.layout as LayoutMode
        if (typeof args.useHolders === 'boolean') patch.useHolders = args.useHolders
        ctrl.updatePack(patch)
        ctrl.logCall('set_topology', args, `Topologi diperbarui: ${JSON.stringify(patch)}`)
        return { ok: true, applied: patch }
      },
    },
    {
      name: 'set_components',
      description: 'Ubah spesifikasi nikel strip, model BMS (jbd-smart/daly-red/jk-active/basic-pcb), posisi pasang BMS, arus BMS, konektor, atau PVC wrap.',
      inputSchema: {
        type: 'object',
        properties: {
          nickelSpecId: { type: 'string', enum: ['ni-015-8', 'ni-020-10', 'ni-020-10-2x', 'ni-cu-sandwich'] },
          includeBms: { type: 'boolean' },
          bmsAmps: { type: 'number' },
          bmsModel: { type: 'string', enum: ['jbd-smart', 'daly-red', 'jk-active', 'basic-pcb'] },
          bmsMount: { type: 'string', enum: ['front', 'top', 'side'] },
          connector: { type: 'string', enum: ['XT60', 'XT90', 'Anderson50', 'DC5521'] },
          showWrap: { type: 'boolean' },
        },
      },
      execute: (args) => {
        const patch: Partial<PackConfig> = {}
        if (typeof args.nickelSpecId === 'string') patch.nickelSpecId = args.nickelSpecId as NickelSpecId
        if (typeof args.includeBms === 'boolean') patch.includeBms = args.includeBms
        if (typeof args.bmsAmps === 'number') patch.bmsAmps = Math.max(15, Math.min(150, Math.round(args.bmsAmps)))
        if (typeof args.bmsModel === 'string') patch.bmsModel = args.bmsModel as BmsModelId
        if (typeof args.bmsMount === 'string') patch.bmsMount = args.bmsMount as BmsMount
        if (typeof args.connector === 'string') patch.connector = args.connector as ConnectorKind
        if (typeof args.showWrap === 'boolean') {
          patch.showWrap = args.showWrap
          ctrl.updateView({ showWrap: args.showWrap })
        }
        ctrl.updatePack(patch)
        ctrl.logCall('set_components', args, `Komponen & BMS diperbarui`)
        return { ok: true, applied: patch }
      },
    },
    {
      name: 'paint_custom_footprint',
      description: 'Atur slot sel yang dinonaktifkan pada 2D custom footprint (mis. membentuk segitiga frame e-bike).',
      inputSchema: {
        type: 'object',
        properties: {
          disabledSlots: { type: 'array', items: { type: 'number' } },
        },
        required: ['disabledSlots'],
      },
      execute: (args) => {
        const slots = Array.isArray(args.disabledSlots) ? args.disabledSlots.map(Number).filter(Number.isInteger) : []
        ctrl.updatePack({ disabledSlots: slots })
        ctrl.logCall('paint_custom_footprint', args, `${slots.length} slot dinonaktifkan`)
        return { ok: true, disabledSlots: slots }
      },
    },
    {
      name: 'find_matching_sellers',
      description: 'Cari dan urutkan bengkel/seller berdasarkan ketersediaan stok sel dan estimasi harga termurah.',
      inputSchema: {
        type: 'object',
        properties: {
          selectCheapestReady: { type: 'boolean' },
        },
      },
      execute: (args) => {
        const s = ctrl.getState()
        const cell = resolveCell(s.cells, s.pack.cellId)
        const layout = buildPackLayout(s.pack, cell)
        const electrical = evaluatePackElectrical(s.pack, cell, layout)
        const ranked = s.sellers
          .map((sel) => estimateSellerQuote(sel, s.pack, cell, layout, electrical))
          .sort((a, b) => Number(b.stockEnough) - Number(a.stockEnough) || a.totalIdr - b.totalIdr)
        if (args.selectCheapestReady && ranked[0]) ctrl.selectSeller(ranked[0].sellerId)
        ctrl.logCall('find_matching_sellers', args, `${ranked.filter((r) => r.stockEnough).length}/${ranked.length} bengkel ready stok`)
        return { sellers: ranked }
      },
    },
    {
      name: 'set_view_mode',
      description: 'Kontrol tampilan 3D PBR: exploded (0..1), kamera (iso/top/bms), layer visibility, atau 2D map.',
      inputSchema: {
        type: 'object',
        properties: {
          exploded: { type: 'number' },
          cameraPreset: { type: 'string', enum: ['iso', 'top', 'bms'] },
          showWrap: { type: 'boolean' },
          show2DMap: { type: 'boolean' },
          buildStep: { type: 'number', description: 'Langkah panduan rakit 1-6 (atau null untuk penuh)' },
        },
      },
      execute: (args) => {
        const patch: Partial<ViewState> = {}
        if (typeof args.exploded === 'number') patch.exploded = Math.max(0, Math.min(1, args.exploded))
        if (args.cameraPreset === 'iso' || args.cameraPreset === 'top' || args.cameraPreset === 'bms') patch.cameraPreset = args.cameraPreset
        if (typeof args.showWrap === 'boolean') patch.showWrap = args.showWrap
        if (typeof args.show2DMap === 'boolean') patch.show2DMap = args.show2DMap
        if (typeof args.buildStep === 'number' || args.buildStep === null) patch.buildStep = args.buildStep as number | null
        ctrl.updateView(patch)
        ctrl.logCall('set_view_mode', args, `View 3D diperbarui`)
        return { ok: true, view: patch }
      },
    },
    {
      name: 'validate_pack',
      description: 'Jalankan cek kelistrikan: ampacity nikel, batas BMS, C-rate, dan keseimbangan grup seri.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => {
        const s = ctrl.getState()
        const cell = resolveCell(s.cells, s.pack.cellId)
        const layout = buildPackLayout(s.pack, cell)
        const electrical = evaluatePackElectrical(s.pack, cell, layout)
        const hasDanger = electrical.checks.some((c) => c.status === 'danger')
        ctrl.logCall('validate_pack', {}, hasDanger ? 'Ada peringatan keamanan!' : 'Semua cek kelistrikan aman')
        return { safe: !hasDanger, checks: electrical.checks, electrical }
      },
    },
    {
      name: 'update_seller_stock',
      description: 'Tool seller: ubah stok pcs & harga per sel untuk bengkel tertentu secara real-time.',
      inputSchema: {
        type: 'object',
        properties: {
          sellerId: { type: 'string' },
          cellId: { type: 'string' },
          stockQty: { type: 'number' },
          priceIdr: { type: 'number' },
        },
        required: ['sellerId', 'cellId', 'stockQty', 'priceIdr'],
      },
      execute: (args) => {
        ctrl.updateSellerStock(String(args.sellerId), String(args.cellId), Number(args.stockQty), Number(args.priceIdr))
        ctrl.logCall('update_seller_stock', args, `Stok ${args.cellId} → ${args.stockQty} pcs (${formatIdr(Number(args.priceIdr))})`)
        return { ok: true }
      },
    },
    {
      name: 'set_quote_fix_price',
      description: 'Tool seller: kirim nilai fix hasil deal WA + ongkir ke tagihan customer.',
      inputSchema: {
        type: 'object',
        properties: {
          code: { type: 'string' },
          fixAmountIdr: { type: 'number' },
          shippingIdr: { type: 'number' },
          dealNote: { type: 'string' },
        },
        required: ['code', 'fixAmountIdr'],
      },
      execute: (args) => {
        ctrl.setQuoteFixPrice(
          String(args.code),
          Number(args.fixAmountIdr),
          Number(args.shippingIdr ?? 0),
          String(args.dealNote ?? 'Kesepakatan via WhatsApp.'),
        )
        ctrl.logCall('set_quote_fix_price', args, `Nota fix ${args.code}: ${formatIdr(Number(args.fixAmountIdr))}`)
        return { ok: true }
      },
    },
  ]
}

/**
 * Registers Rakit tools onto:
 * 1. Browser-native WebMCP (`navigator.modelContext.registerTool`) when available
 * 2. `window.__RAKIT_MCP__` direct programmatic JSON-RPC bridge
 * 3. `window.postMessage` JSON-RPC 2.0 listener for extensions / local MCP relay tabs
 */
export function mountClientSideMcp(tools: McpToolSpec[]): () => void {
  const byName = new Map(tools.map((t) => [t.name, t]))

  // 1. WebMCP native API
  const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithModelContext) : null
  if (nav?.modelContext?.registerTool) {
    for (const t of tools) {
      try {
        nav.modelContext.registerTool({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          execute: (args) => t.execute(args ?? {}),
        })
      } catch {
        // Ignore duplicate registration across HMR
      }
    }
  }

  // 2. Programmatic window bridge
  const invoke = async (name: string, args: Record<string, unknown> = {}) => {
    const tool = byName.get(name)
    if (!tool) throw new Error(`Unknown Rakit MCP tool: ${name}`)
    return await tool.execute(args)
  }

  const bridge = {
    protocol: 'rakit-client-mcp/1.0',
    listTools: () => tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
    callTool: invoke,
  }
  ;(window as unknown as { __RAKIT_MCP__?: typeof bridge }).__RAKIT_MCP__ = bridge

  // 3. postMessage JSON-RPC 2.0 bridge (for browser extensions or local MCP relay)
  const onMessage = async (ev: MessageEvent) => {
    const data = ev.data
    if (!data || typeof data !== 'object' || data.jsonrpc !== '2.0' || !data.method) return
    if (data.method === 'tools/list') {
      ev.source?.postMessage(
        { jsonrpc: '2.0', id: data.id, result: { tools: bridge.listTools() } },
        { targetOrigin: '*' },
      )
      return
    }
    if (data.method === 'tools/call' && data.params?.name) {
      try {
        const out = await invoke(String(data.params.name), (data.params.arguments ?? {}) as Record<string, unknown>)
        ev.source?.postMessage(
          { jsonrpc: '2.0', id: data.id, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } },
          { targetOrigin: '*' },
        )
      } catch (err) {
        ev.source?.postMessage(
          { jsonrpc: '2.0', id: data.id, error: { code: -32000, message: String(err) } },
          { targetOrigin: '*' },
        )
      }
    }
  }
  window.addEventListener('message', onMessage)

  return () => {
    window.removeEventListener('message', onMessage)
    if (nav?.modelContext?.unregisterTool) {
      for (const t of tools) {
        try {
          nav.modelContext.unregisterTool(t.name)
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  }
}

export type RelayStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

/**
 * Connects the browser's live client-side WebMCP tools to the local stdio <-> WebSocket relay
 * (`node scripts/mcp-relay.mjs`) so Claude Desktop, Cursor, or Antigravity can drive the 3D builder live.
 */
export function connectLocalMcpRelay(
  getTools: () => McpToolSpec[],
  onStatus: (status: RelayStatus, detail?: string) => void,
  url = 'ws://127.0.0.1:4789',
): () => void {
  let closed = false
  let ws: WebSocket | null = null
  let retryTimer: number | null = null

  const connect = () => {
    if (closed) return
    onStatus('connecting', url)
    try {
      ws = new WebSocket(url)
    } catch (err) {
      onStatus('error', String(err))
      return
    }

    ws.onopen = () => {
      if (closed) return
      onStatus('connected', url)
    }

    ws.onmessage = async (ev) => {
      let msg: { jsonrpc?: string; id?: unknown; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } }
      try {
        msg = JSON.parse(String(ev.data))
      } catch {
        return
      }
      if (msg.jsonrpc !== '2.0' || !msg.method) return
      const tools = getTools()

      if (msg.method === 'tools/list') {
        ws?.send(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
            },
          }),
        )
        return
      }

      if (msg.method === 'tools/call' && msg.params?.name) {
        const target = tools.find((t) => t.name === msg.params?.name)
        if (!target) {
          ws?.send(
            JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              error: { code: -32601, message: `Unknown Rakit MCP tool: ${msg.params.name}` },
            }),
          )
          return
        }
        try {
          const out = await target.execute(msg.params.arguments ?? {})
          ws?.send(
            JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: { content: [{ type: 'text', text: JSON.stringify(out) }] },
            }),
          )
        } catch (err) {
          ws?.send(
            JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              error: { code: -32000, message: String(err) },
            }),
          )
        }
      }
    }

    ws.onerror = () => {
      if (!closed) onStatus('error', 'Pastikan `node scripts/mcp-relay.mjs` sedang berjalan.')
    }

    ws.onclose = () => {
      if (closed) return
      onStatus('disconnected', 'Mencoba sambung ulang…')
      retryTimer = window.setTimeout(connect, 3500)
    }
  }

  connect()

  return () => {
    closed = true
    if (retryTimer !== null) window.clearTimeout(retryTimer)
    ws?.close()
    onStatus('disconnected')
  }
}
