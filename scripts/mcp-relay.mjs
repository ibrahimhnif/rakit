#!/usr/bin/env node
/**
 * LiosRakit Client-Side WebMCP Local Relay (Zero Dependencies, Node 20+)
 *
 * Bridges an MCP host over stdio (Claude Desktop, Cursor, Antigravity, Codex CLI)
 * to a live https://rakit.liostech.id (or http://localhost:5173) browser tab
 * over a lightweight local RFC 6455 WebSocket on ws://127.0.0.1:4789.
 *
 * Usage:
 *   node scripts/mcp-relay.mjs [--port 4789]
 */
import crypto from 'node:crypto'
import http from 'node:http'
import readline from 'node:readline'

const portArgIdx = process.argv.indexOf('--port')
const PORT = portArgIdx !== -1 && process.argv[portArgIdx + 1] ? Number(process.argv[portArgIdx + 1]) : 4789
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

/** @type {import('node:net').Socket | null} */
let activeSocket = null
/** @type {Map<string, { resolve: (v: any) => void, reject: (e: Error) => void, timer: NodeJS.Timeout }>} */
const pending = new Map()
let nextReqId = 1

function logErr(msg) {
  process.stderr.write(`[rakit-mcp-relay] ${msg}\n`)
}

/** Encode a UTF-8 string into an unmasked server-to-client RFC 6455 text frame. */
function encodeWsFrame(text, opcode = 0x1) {
  const payload = Buffer.from(text, 'utf8')
  const len = payload.length
  let header
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len])
  } else if (len < 65536) {
    header = Buffer.alloc(4)
    header[0] = 0x80 | opcode
    header[1] = 126
    header.writeUInt16BE(len, 2)
  } else {
    header = Buffer.alloc(10)
    header[0] = 0x80 | opcode
    header[1] = 127
    header.writeBigUInt64BE(BigInt(len), 2)
  }
  return Buffer.concat([header, payload])
}

/** Decode complete client-to-server RFC 6455 frames from a growing Buffer. */
function parseWsFrames(buf) {
  const frames = []
  let offset = 0
  while (offset + 2 <= buf.length) {
    const b0 = buf[offset]
    const b1 = buf[offset + 1]
    const opcode = b0 & 0x0f
    const masked = (b1 & 0x80) !== 0
    let payloadLen = b1 & 0x7f
    let pos = offset + 2

    if (payloadLen === 126) {
      if (pos + 2 > buf.length) break
      payloadLen = buf.readUInt16BE(pos)
      pos += 2
    } else if (payloadLen === 127) {
      if (pos + 8 > buf.length) break
      payloadLen = Number(buf.readBigUInt64BE(pos))
      pos += 8
    }

    const maskLen = masked ? 4 : 0
    if (pos + maskLen + payloadLen > buf.length) break

    let payload = buf.subarray(pos + maskLen, pos + maskLen + payloadLen)
    if (masked) {
      const mask = buf.subarray(pos, pos + 4)
      const unmasked = Buffer.alloc(payloadLen)
      for (let i = 0; i < payloadLen; i++) unmasked[i] = payload[i] ^ mask[i & 3]
      payload = unmasked
    }
    frames.push({ opcode, payload })
    offset = pos + maskLen + payloadLen
  }
  return { frames, rest: buf.subarray(offset) }
}

function sendToBrowser(method, params = {}) {
  return new Promise((resolve, reject) => {
    if (!activeSocket || activeSocket.destroyed) {
      reject(
        new Error(
          `Tab browser LiosRakit belum tersambung ke ws://127.0.0.1:${PORT}. Buka https://rakit.liostech.id → klik WebMCP → aktifkan "Local MCP Relay".`,
        ),
      )
      return
    }
    const id = `r-${nextReqId++}`
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(`Timeout menunggu respons browser untuk ${method}`))
    }, 15_000)
    pending.set(id, { resolve, reject, timer })
    activeSocket.write(encodeWsFrame(JSON.stringify({ jsonrpc: '2.0', id, method, params })))
  })
}

// Local HTTP + WebSocket upgrade server (bound strictly to loopback 127.0.0.1)
const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ service: 'rakit-mcp-relay', connected: Boolean(activeSocket && !activeSocket.destroyed) }))
})

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key']
  if (!key || typeof key !== 'string') {
    socket.destroy()
    return
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64')
  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n'),
  )

  if (activeSocket && !activeSocket.destroyed) {
    activeSocket.destroy()
  }
  activeSocket = socket
  logErr(`Browser tab terhubung pada ws://127.0.0.1:${PORT}`)

  let recv = Buffer.alloc(0)
  socket.on('data', (chunk) => {
    recv = Buffer.concat([recv, chunk])
    const { frames, rest } = parseWsFrames(recv)
    recv = rest
    for (const f of frames) {
      if (f.opcode === 0x8) {
        socket.end()
        return
      }
      if (f.opcode === 0x9) {
        // Ping -> Pong
        socket.write(encodeWsFrame(f.payload.toString('utf8'), 0x0a))
        continue
      }
      if (f.opcode === 0x1) {
        try {
          const msg = JSON.parse(f.payload.toString('utf8'))
          const entry = msg.id ? pending.get(String(msg.id)) : null
          if (entry) {
            clearTimeout(entry.timer)
            pending.delete(String(msg.id))
            if (msg.error) entry.reject(new Error(msg.error.message || 'Browser MCP error'))
            else entry.resolve(msg.result)
          }
        } catch (err) {
          logErr(`Invalid JSON from browser: ${String(err)}`)
        }
      }
    }
  })

  socket.on('close', () => {
    if (activeSocket === socket) activeSocket = null
    logErr('Browser tab terputus.')
  })
  socket.on('error', () => {
    if (activeSocket === socket) activeSocket = null
  })
})

server.listen(PORT, '127.0.0.1', () => {
  logErr(`Menunggu koneksi browser tab pada ws://127.0.0.1:${PORT} ...`)
})

// MCP JSON-RPC 2.0 stdio transport
function writeStdio(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`)
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', async (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  let msg
  try {
    msg = JSON.parse(trimmed)
  } catch {
    return
  }
  const { id, method, params } = msg
  if (method === 'notifications/initialized') return

  try {
    if (method === 'initialize') {
      writeStdio({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'liosrakit-webmcp-relay', version: '1.0.0' },
        },
      })
      return
    }
    if (method === 'ping') {
      writeStdio({ jsonrpc: '2.0', id, result: {} })
      return
    }
    if (method === 'tools/list') {
      const result = await sendToBrowser('tools/list', {})
      writeStdio({ jsonrpc: '2.0', id, result })
      return
    }
    if (method === 'tools/call') {
      const result = await sendToBrowser('tools/call', params ?? {})
      writeStdio({ jsonrpc: '2.0', id, result })
      return
    }
    if (id !== undefined) {
      writeStdio({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } })
    }
  } catch (err) {
    if (id !== undefined) {
      writeStdio({ jsonrpc: '2.0', id, error: { code: -32000, message: String(err instanceof Error ? err.message : err) } })
    }
  }
})

rl.on('close', () => {
  server.close()
  process.exit(0)
})
