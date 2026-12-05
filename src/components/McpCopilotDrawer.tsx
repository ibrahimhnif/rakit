import { useState } from 'react'
import type { McpToolLogEntry } from '../core/types'
import { runCopilotPrompt, type ByokConfig, type CopilotMessage } from '../mcp/copilot'
import type { McpToolSpec, RelayStatus } from '../mcp/webmcp'

interface Props {
  tools: McpToolSpec[]
  log: McpToolLogEntry[]
  relayEnabled: boolean
  relayStatus: RelayStatus
  relayDetail?: string
  onToggleRelay: () => void
  onClose: () => void
}

const QUICK_PROMPTS = [
  'Buatkan baterai 48V 20Ah 21700 buat e-bike arus 40A',
  'Ganti ke 12V LiFePO4 32700 untuk camping & cari bengkel ready',
  'Bikin pack 6S 2P Sony VTC6 buat FPV',
  'Buka mode exploded 3D biar kelihatan susunannya',
]

export function McpCopilotDrawer({
  tools,
  log,
  relayEnabled,
  relayStatus,
  relayDetail,
  onToggleRelay,
  onClose,
}: Props) {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [showByok, setShowByok] = useState(false)
  const [showRelayHelp, setShowRelayHelp] = useState(false)
  const [byok, setByok] = useState<ByokConfig>({
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    apiKey: '',
    model: 'openai/gpt-4o-mini',
  })
  const [messages, setMessages] = useState<CopilotMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Halo! Ketik kebutuhan bateraimu (mis. "48V 20Ah 21700 buat e-bike 40A") — saya langsung memanggil tool client-side MCP untuk mengubah 3D pack, cek ampacity nikel, dan pilihkan bengkel yang ready stock.',
    },
  ])

  const send = async (text: string) => {
    const clean = text.trim()
    if (!clean || busy) return
    setInput('')
    setBusy(true)
    const uid = `u-${Date.now()}`
    setMessages((prev) => [...prev, { id: uid, role: 'user', text: clean }])
    try {
      const res = await runCopilotPrompt(clean, tools, byok.apiKey ? byok : undefined)
      const next: CopilotMessage[] = []
      for (const tc of res.toolCalls) {
        next.push({ id: `t-${Date.now()}-${Math.random()}`, role: 'tool', text: `mcp → ${tc}` })
      }
      next.push({ id: `a-${Date.now()}`, role: 'assistant', text: res.reply })
      setMessages((prev) => [...prev, ...next])
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'assistant', text: `Gagal memanggil LLM: ${String(err)}` },
      ])
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mcp-panel" aria-label="AI Copilot & Client-Side WebMCP">
      <div className="sec-h" style={{ marginBottom: 8 }}>
        <span>AI Copilot &amp; Client-Side WebMCP ({tools.length} tools aktif)</span>
        <div className="btn-row">
          <button type="button" className="btn sm ghost" onClick={() => setShowByok((v) => !v)}>
            {byok.apiKey ? 'BYOK Aktif' : 'Atur BYOK / Ollama'}
          </button>
          <button type="button" className="btn sm ghost" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>

      <div className="typed" style={{ fontSize: 11, opacity: 0.78, marginBottom: 8 }}>
        Terpasang di <code>navigator.modelContext</code> (WebMCP), <code>window.__RAKIT_MCP__</code>,{' '}
        <code>postMessage</code> JSON-RPC 2.0, &amp; Local Relay WebSocket.
      </div>

      <div className="ledger" style={{ marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="typed" style={{ fontSize: 11.5 }}>
            <strong>Local MCP Relay (Claude / Cursor / Antigravity):</strong>{' '}
            <span style={{ color: relayStatus === 'connected' ? 'var(--ok)' : 'var(--stamp)' }}>
              {relayEnabled ? relayStatus.toUpperCase() : 'NONAKTIF'}
            </span>
            {relayDetail && relayEnabled ? ` · ${relayDetail}` : ''}
          </div>
          <div className="btn-row">
            <button type="button" className={`btn sm ${relayEnabled ? 'red' : ''}`} onClick={onToggleRelay}>
              {relayEnabled ? 'Putuskan Relay' : 'Hubungkan ws://127.0.0.1:4789'}
            </button>
            <button type="button" className="btn sm ghost" onClick={() => setShowRelayHelp((v) => !v)}>
              {showRelayHelp ? 'Sembunyikan Config' : 'Cara Pakai'}
            </button>
          </div>
        </div>
        {showRelayHelp && (
          <pre
            className="typed"
            style={{
              margin: 0,
              padding: 8,
              fontSize: 10.5,
              background: 'var(--paper-soft)',
              border: '1px dashed var(--rule)',
              overflowX: 'auto',
            }}
          >{`// Tambahkan di claude_desktop_config.json / .cursor/mcp.json:
{
  "mcpServers": {
    "liosrakit": {
      "command": "node",
      "args": ["/path/to/rakit/scripts/mcp-relay.mjs"]
    }
  }
}`}</pre>
        )}
      </div>

      {showByok && (
        <div className="ledger" style={{ marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="field-grid">
            <div>
              <label className="field-lbl">OpenAI-Compatible Endpoint (OpenRouter / Ollama)</label>
              <input
                className="nota-input"
                value={byok.endpoint}
                onChange={(e) => setByok({ ...byok, endpoint: e.target.value })}
              />
            </div>
            <div>
              <label className="field-lbl">Model</label>
              <input
                className="nota-input"
                value={byok.model}
                onChange={(e) => setByok({ ...byok, model: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="field-lbl">API Key (disimpan di memori browser saja; kosongkan untuk mode lokal gratis)</label>
            <input
              className="nota-input"
              type="password"
              placeholder="sk-or-..."
              value={byok.apiKey}
              onChange={(e) => setByok({ ...byok, apiKey: e.target.value })}
            />
          </div>
        </div>
      )}

      <div className="btn-row" style={{ marginBottom: 6 }}>
        {QUICK_PROMPTS.map((q) => (
          <button key={q} type="button" className="btn sm ghost" onClick={() => void send(q)}>
            {q}
          </button>
        ))}
      </div>

      <div className="mcp-chat">
        {messages.map((m) => (
          <div key={m.id} className={`chat-msg ${m.role}`}>
            {m.text}
          </div>
        ))}
      </div>

      <form
        style={{ display: 'flex', gap: 8 }}
        onSubmit={(e) => {
          e.preventDefault()
          void send(input)
        }}
      >
        <input
          className="nota-input"
          placeholder='Tulis kebutuhan baterai (mis. "72V 15Ah 21700 arus 50A")...'
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={busy}
        />
        <button type="submit" className="btn sm" disabled={busy}>
          {busy ? 'Memproses…' : 'Kirim'}
        </button>
      </form>

      {log.length > 0 && (
        <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px dashed var(--rule)' }}>
          <div className="form-f" style={{ fontSize: 11.5, fontWeight: 800, marginBottom: 4 }}>
            LOG PEMANGGILAN TOOL MCP TERBARU
          </div>
          <div className="typed" style={{ fontSize: 10.5, opacity: 0.82 }}>
            {log.slice(0, 4).map((entry) => (
              <div key={entry.id}>
                [{entry.timestamp}] {entry.tool}() → {entry.summary}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
