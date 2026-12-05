import type { McpToolSpec } from './webmcp'

export interface CopilotMessage {
  id: string
  role: 'user' | 'assistant' | 'tool'
  text: string
}

export interface ByokConfig {
  endpoint: string
  apiKey: string
  model: string
}

/**
 * Runs a user prompt against Rakit's client-side MCP tools.
 * - If user configures BYOK (OpenAI-compatible / OpenRouter / local Ollama), calls real LLM tool-calling.
 * - Otherwise runs an instant built-in Indonesian battery intent parser that calls the exact same MCP tools!
 */
export async function runCopilotPrompt(
  prompt: string,
  tools: McpToolSpec[],
  byok?: ByokConfig,
): Promise<{ toolCalls: string[]; reply: string }> {
  if (byok?.apiKey && byok.endpoint) {
    return runByokLlm(prompt, tools, byok)
  }
  return runLocalIntentToMcp(prompt, tools)
}

async function runLocalIntentToMcp(
  prompt: string,
  tools: McpToolSpec[],
): Promise<{ toolCalls: string[]; reply: string }> {
  const byName = new Map(tools.map((t) => [t.name, t]))
  const p = prompt.toLowerCase()
  const toolCalls: string[] = []

  // Exploded / view commands
  if (p.includes('explode') || p.includes('bongkar') || p.includes('lapisan')) {
    const exploded = p.includes('tutup') || p.includes('rapat') ? 0 : 0.85
    await byName.get('set_view_mode')?.execute({ exploded })
    toolCalls.push(`set_view_mode({ exploded: ${exploded} })`)
    return {
      toolCalls,
      reply:
        exploded > 0
          ? 'Tampilan 3D dibuka ke mode Exploded — kamu bisa lihat urutan lapisan holder, fishpaper, nikel strip, dan BMS.'
          : 'Tampilan 3D dirapatkan kembali ke mode Assembled.',
    }
  }

  if (p.includes('pvc') || p.includes('wrap') || p.includes('bungkus')) {
    const showWrap = !(p.includes('lepas') || p.includes('buka') || p.includes('hilang'))
    await byName.get('set_components')?.execute({ showWrap })
    toolCalls.push(`set_components({ showWrap: ${showWrap} })`)
    return {
      toolCalls,
      reply: showWrap ? 'PVC heat-shrink wrap transparan ditampilkan di 3D.' : 'PVC heat-shrink wrap disembunyikan.',
    }
  }

  // Parse voltage, Ah, amps, cell, service from natural Indonesian prompt
  const vMatch = p.match(/(\d+(?:[.,]\d+)?)\s*v\b/)
  const ahMatch = p.match(/(\d+(?:[.,]\d+)?)\s*ah\b/)
  const aMatch = p.match(/(\d+)\s*a\b/)
  const sMatch = p.match(/(\d+)\s*s\b/)
  const pMatch = p.match(/(\d+)\s*p\b/)

  const cellQuery = p.includes('prismatic') || p.includes('105')
    ? 'eve-lf105'
    : p.includes('lifepo4') || p.includes('lfp') || p.includes('32700') || p.includes('camping') || p.includes('solar')
      ? 'eve-32700'
      : p.includes('50e') || p.includes('touring')
        ? 'samsung-50e'
        : p.includes('35e') || p.includes('18650')
          ? 'samsung-35e'
          : p.includes('vtc6') || p.includes('fpv') || p.includes('drone')
            ? 'sony-vtc6'
            : p.includes('p42a') || p.includes('21700') || p.includes('ebike') || p.includes('e-bike')
              ? 'molicel-p42a'
              : undefined

  const service = p.includes('repack')
    ? 'repack'
    : p.includes('bms') && p.includes('servis')
      ? 'bms_service'
      : undefined

  if (sMatch && pMatch) {
    const series = Number(sMatch[1])
    const parallel = Number(pMatch[1])
    if (cellQuery) {
      await byName.get('configure_target')?.execute({ cellQuery, targetAmps: aMatch ? Number(aMatch[1]) : undefined })
    }
    await byName.get('set_topology')?.execute({ series, parallel })
    toolCalls.push(`set_topology({ series: ${series}, parallel: ${parallel} })`)
    const check = (await byName.get('validate_pack')?.execute({})) as { safe: boolean }
    toolCalls.push('validate_pack()')
    const sellers = (await byName.get('find_matching_sellers')?.execute({ selectCheapestReady: true })) as {
      sellers: Array<{ sellerName: string; totalIdr: number; stockEnough: boolean }>
    }
    toolCalls.push('find_matching_sellers({ selectCheapestReady: true })')
    const best = sellers.sellers[0]
    return {
      toolCalls,
      reply: `Pack disusun ${series}S${parallel}P. ${check.safe ? 'Semua cek kelistrikan aman.' : 'Perhatikan peringatan keamanan di panel cek.'} Bengkel terbaik: ${best?.sellerName} (estimasi Rp${Math.round(best?.totalIdr ?? 0).toLocaleString('id-ID')}).`,
    }
  }

  if (vMatch || ahMatch || cellQuery || aMatch || service) {
    const args: Record<string, unknown> = { autoPickSeller: true }
    if (vMatch) args.targetVoltage = Number(vMatch[1].replace(',', '.'))
    else if (p.includes('fpv')) args.targetVoltage = 22.2
    else if (p.includes('camping') || p.includes('solar')) args.targetVoltage = 12.8
    if (ahMatch) args.targetAh = Number(ahMatch[1].replace(',', '.'))
    if (aMatch) args.targetAmps = Number(aMatch[1])
    if (cellQuery) args.cellQuery = cellQuery
    if (service) args.service = service

    const res = (await byName.get('configure_target')?.execute(args)) as {
      topology: string
      seller: string
      estimateIdr: number
      electrical: { nominalVoltage: number; capacityAh: number; energyWh: number }
    }
    toolCalls.push(`configure_target(${JSON.stringify(args)})`)
    const val = (await byName.get('validate_pack')?.execute({})) as { safe: boolean }
    toolCalls.push('validate_pack()')
    return {
      toolCalls,
      reply: `Selesai diracik: ${res.topology} (${res.electrical.nominalVoltage}V · ${res.electrical.capacityAh}Ah · ${res.electrical.energyWh}Wh). ${val.safe ? 'Nikel & BMS aman.' : 'Ada catatan keamanan, cek panel kiri.'} Otomatis dipilih ${res.seller} dengan estimasi Rp${Math.round(res.estimateIdr).toLocaleString('id-ID')}.`,
    }
  }

  // Fallback: inspect state & recommend ready seller
  const res = (await byName.get('find_matching_sellers')?.execute({ selectCheapestReady: true })) as {
    sellers: Array<{ sellerName: string; totalIdr: number; stockEnough: boolean }>
  }
  toolCalls.push('find_matching_sellers({ selectCheapestReady: true })')
  const ready = res.sellers.filter((s) => s.stockEnough)
  return {
    toolCalls,
    reply: `Saat ini ada ${ready.length} bengkel yang stok selnya cukup. Paling hemat: ${res.sellers[0]?.sellerName} (Rp${Math.round(res.sellers[0]?.totalIdr ?? 0).toLocaleString('id-ID')}). Kamu bisa ketik spek seperti "48V 20Ah 21700 buat e-bike 40A" atau "12V LiFePO4 32700 camping".`,
  }
}

async function runByokLlm(
  prompt: string,
  tools: McpToolSpec[],
  byok: ByokConfig,
): Promise<{ toolCalls: string[]; reply: string }> {
  const byName = new Map(tools.map((t) => [t.name, t]))
  const openAiTools = tools.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.inputSchema },
  }))
  const res = await fetch(byok.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${byok.apiKey}`,
    },
    body: JSON.stringify({
      model: byok.model || 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content:
            'Kamu asisten teknisi Rakit (platform perantara rakit baterai 3D di Indonesia). Gunakan tool yang tersedia untuk mengubah pack 3D, cek keamanan, dan memilih bengkel ready stock. Jawab singkat dalam bahasa Indonesia.',
        },
        { role: 'user', content: prompt },
      ],
      tools: openAiTools,
      tool_choice: 'auto',
    }),
  })
  if (!res.ok) throw new Error(`LLM endpoint error HTTP ${res.status}`)
  const data = (await res.json()) as {
    choices?: Array<{
      message?: {
        content?: string | null
        tool_calls?: Array<{ function: { name: string; arguments: string } }>
      }
    }>
  }
  const msg = data.choices?.[0]?.message
  const toolCalls: string[] = []
  const results: string[] = []
  for (const tc of msg?.tool_calls ?? []) {
    const parsedArgs = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>
    const out = await byName.get(tc.function.name)?.execute(parsedArgs)
    toolCalls.push(`${tc.function.name}(${tc.function.arguments})`)
    results.push(JSON.stringify(out))
  }
  return {
    toolCalls,
    reply: msg?.content || (results.length ? 'Konfigurasi pack 3D & estimasi sudah diperbarui lewat tool MCP.' : 'Selesai.'),
  }
}
