import { DEFAULT_SELLERS } from '../src/core/catalog'
import type { QuotePayment, QuoteRecord, Seller, ServiceKind } from '../src/core/types'
import {
  clearSessionCookieHeader,
  createSessionToken,
  hashPin,
  readCookie,
  SESSION_COOKIE,
  sessionCookieHeader,
  verifyPin,
  verifySessionToken,
} from './auth'
import { resolvePageMeta, rewriteHtmlHead } from './meta'
import { buildBillId, createQrisBill, verifyInternalToken } from './pay'

export interface Env {
  ASSETS: Fetcher
  DB: D1Database
  FILES?: R2Bucket
  PUBLIC_ORIGIN?: string
  PAY_URL?: string
  PAY_INTERNAL_TOKEN?: string
  SESSION_SECRET?: string
}

const json = (data: unknown, status = 200, extraHeaders?: Record<string, string>) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders },
  })

const sessionSecretOf = (env: Env) => env.SESSION_SECRET || 'rakit-local-dev-session-secret'

async function ensureSeedSellers(env: Env): Promise<Seller[]> {
  const { results } = await env.DB.prepare('SELECT config_json FROM sellers ORDER BY completed_packs DESC').all<{
    config_json: string
  }>()
  if (results.length > 0) {
    return results.map((r) => JSON.parse(r.config_json) as Seller)
  }
  const now = new Date().toISOString()
  for (const s of DEFAULT_SELLERS) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO sellers (id, slug, name, city, whatsapp, rating, completed_packs, lead_time, warranty, verified, config_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        s.id,
        s.slug,
        s.name,
        s.city,
        s.whatsapp,
        s.rating,
        s.completedPacks,
        s.leadTime,
        s.warranty,
        s.verified ? 1 : 0,
        JSON.stringify(s),
        now,
      )
      .run()
  }
  return DEFAULT_SELLERS
}

interface QuoteRow {
  code: string
  seller_id: string
  status: QuoteRecord['status']
  customer_name: string
  customer_whatsapp: string
  customer_note: string
  pack_json: string
  cell_json: string
  estimated_total_idr: number
  fix_amount_idr: number | null
  shipping_idr: number | null
  deal_note: string | null
  tracking_number: string | null
  qc_proof_url: string | null
  qc_note: string | null
  payment_json: string | null
  created_at: string
  updated_at: string
}

function rowToQuote(row: QuoteRow, sellers: Seller[]): QuoteRecord {
  const seller = sellers.find((s) => s.id === row.seller_id)
  return {
    code: row.code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    status: row.status,
    sellerId: row.seller_id,
    sellerName: seller?.name ?? row.seller_id,
    sellerWhatsapp: seller?.whatsapp ?? '',
    customerName: row.customer_name,
    customerWhatsapp: row.customer_whatsapp,
    customerNote: row.customer_note,
    pack: JSON.parse(row.pack_json),
    cellSnapshot: JSON.parse(row.cell_json),
    estimatedTotalIdr: row.estimated_total_idr,
    fixAmountIdr: row.fix_amount_idr,
    shippingIdr: row.shipping_idr,
    dealNote: row.deal_note,
    trackingNumber: row.tracking_number,
    qcProofUrl: row.qc_proof_url ?? null,
    qcNote: row.qc_note ?? null,
    payment: row.payment_json ? (JSON.parse(row.payment_json) as QuotePayment) : null,
  }
}

async function issuePaymentForQuote(
  env: Env,
  args: { code: string; sellerId: string; totalIdr: number; origin: string; attempt: number },
): Promise<QuotePayment> {
  const now = new Date().toISOString()
  const expiresAt = new Date(Date.now() + 24 * 3600_000).toISOString()
  let payment: QuotePayment
  let providerRef: string | null = null

  if (env.PAY_INTERNAL_TOKEN) {
    const bill = await createQrisBill(env, {
      quoteCode: args.code,
      amountIdr: args.totalIdr,
      returnUrl: `${args.origin}/pesanan/${encodeURIComponent(args.code)}`,
      attempt: args.attempt,
    })
    providerRef = bill.providerRef
    payment = {
      billId: bill.billId,
      status: 'pending',
      amountIdr: args.totalIdr,
      qrCode: bill.paymentCode || '',
      paymentUrl: bill.paymentUrl,
      expiresAt,
      paidAt: null,
    }
  } else {
    const billId = buildBillId(args.code, args.attempt)
    payment = {
      billId,
      status: 'pending',
      amountIdr: args.totalIdr,
      qrCode: `00020101021226660016ID.LIOSTECH.RAKIT01189360050300000898240210${billId.slice(0, 10)}0303UMI5204573253033605407${args.totalIdr}5802ID5914LIOSRAKIT ID6007BANDUNG6304A1B2`,
      paymentUrl: `${env.PAY_URL || 'https://pay.liostech.id'}/q/${billId}`,
      expiresAt,
      paidAt: null,
    }
  }

  // Record in D1 payments ledger (ignore if migration not yet applied in older local env)
  try {
    await env.DB.prepare(
      `UPDATE payments SET status = 'cancelled', updated_at = ? WHERE quote_code = ? AND status = 'pending'`,
    )
      .bind(now, args.code)
      .run()
    await env.DB.prepare(
      `INSERT INTO payments (id, quote_code, seller_id, amount_idr, status, provider_ref, payment_code, payment_url, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        payment.billId,
        args.code,
        args.sellerId,
        args.totalIdr,
        providerRef,
        payment.qrCode,
        payment.paymentUrl,
        expiresAt,
        now,
        now,
      )
      .run()
  } catch (e) {
    console.warn('payments table write skipped:', e)
  }

  return payment
}

/** Deduct seller cell stock when an order moves to paid (new_pack or repack). */
async function deductStockOnPaid(env: Env, quote: QuoteRecord): Promise<void> {
  if (quote.pack.service !== 'new_pack' && quote.pack.service !== 'repack') return
  const row = await env.DB.prepare('SELECT config_json FROM sellers WHERE id = ?')
    .bind(quote.sellerId)
    .first<{ config_json: string }>()
  if (!row) return
  const seller = JSON.parse(row.config_json) as Seller
  const cellId = quote.pack.cellId
  const entry = seller.stock[cellId]
  if (!entry) return
  const used = Math.max(0, quote.pack.series * quote.pack.parallel * (quote.pack.layers || 1) - (quote.pack.disabledSlots?.length || 0))
  entry.stockQty = Math.max(0, entry.stockQty - used)
  await env.DB.prepare('UPDATE sellers SET config_json = ?, updated_at = ? WHERE id = ?')
    .bind(JSON.stringify(seller), new Date().toISOString(), seller.id)
    .run()
}

async function requireSellerAuth(request: Request, env: Env, targetSellerId: string): Promise<Response | null> {
  const token = readCookie(request, SESSION_COOKIE)
  const session = await verifySessionToken(token, sessionSecretOf(env))
  if (!session) return json({ error: 'Silakan masuk ke akun bengkel terlebih dahulu.' }, 401)
  if (session.sellerId !== targetSellerId) {
    return json({ error: 'Akses ditolak: sesi bengkel tidak cocok.' }, 403)
  }
  return null
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const isHttps = url.protocol === 'https:'

    // Serve SPA HTML with dynamic OG meta for /, /bengkel/*, and /pesanan/*
    if (!url.pathname.startsWith('/api/')) {
      const assetRes = await env.ASSETS.fetch(request)
      if ((assetRes.headers.get('Content-Type') || '').includes('text/html')) {
        try {
          const sellers = await ensureSeedSellers(env)
          const meta = resolvePageMeta(env.PUBLIC_ORIGIN || url.origin, url.pathname, sellers)
          return rewriteHtmlHead(assetRes, meta)
        } catch (e) {
          console.error('meta rewrite fallback:', e)
        }
      }
      return assetRes
    }

    try {
      // GET /api/bootstrap -> sellers + recent quotes + active seller session
      if (url.pathname === '/api/bootstrap' && request.method === 'GET') {
        const sellers = await ensureSeedSellers(env)
        const { results } = await env.DB.prepare('SELECT * FROM quotes ORDER BY created_at DESC LIMIT 30').all<QuoteRow>()
        const session = await verifySessionToken(readCookie(request, SESSION_COOKIE), sessionSecretOf(env))
        return json({
          sellers,
          quotes: results.map((r) => rowToQuote(r, sellers)),
          sessionSellerId: session?.sellerId ?? null,
        })
      }

      // GET /api/quotes/:code -> single quote lookup for /pesanan/:code permalink
      const quoteGetMatch = url.pathname.match(/^\/api\/quotes\/([^/]+)$/)
      if (quoteGetMatch && request.method === 'GET') {
        const code = decodeURIComponent(quoteGetMatch[1])
        const sellers = await ensureSeedSellers(env)
        const row = await env.DB.prepare('SELECT * FROM quotes WHERE code = ?').bind(code).first<QuoteRow>()
        if (!row) return json({ error: 'Quote tidak ditemukan.' }, 404)
        return json(rowToQuote(row, sellers))
      }

      // POST /api/auth/login -> verify seller PIN and issue HttpOnly session cookie
      if (url.pathname === '/api/auth/login' && request.method === 'POST') {
        const body = (await request.json()) as { sellerId?: string; pin?: string }
        if (!body.sellerId || !body.pin) return json({ error: 'Pilih bengkel dan masukkan PIN.' }, 400)
        await ensureSeedSellers(env)
        const row = await env.DB.prepare('SELECT id, pin_hash FROM sellers WHERE id = ?')
          .bind(body.sellerId)
          .first<{ id: string; pin_hash: string | null }>()
        if (!row) return json({ error: 'Bengkel tidak ditemukan.' }, 404)
        const ok = await verifyPin(body.pin, row.id, row.pin_hash)
        if (!ok) return json({ error: 'PIN bengkel salah. (Bengkel demo: PIN 1234)' }, 401)
        const token = await createSessionToken(row.id, sessionSecretOf(env))
        return json({ ok: true, sellerId: row.id }, 200, { 'Set-Cookie': sessionCookieHeader(token, isHttps) })
      }

      // POST /api/auth/logout -> clear seller session cookie
      if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
        return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookieHeader(isHttps) })
      }

      // POST /api/sellers -> register a new seller workshop with PIN & auto-login
      if (url.pathname === '/api/sellers' && request.method === 'POST') {
        const body = (await request.json()) as Seller & { pin?: string }
        if (!body.id || !body.name || !body.whatsapp) return json({ error: 'Nama bengkel & WA wajib diisi.' }, 400)
        const pin = (body.pin || '1234').trim()
        if (pin.length < 4) return json({ error: 'PIN minimal 4 karakter.' }, 400)
        const pinHash = await hashPin(pin, body.id)
        const { pin: _discardPin, ...seller } = body
        void _discardPin
        const now = new Date().toISOString()
        await env.DB.prepare(
          `INSERT INTO sellers (id, slug, name, city, whatsapp, rating, completed_packs, lead_time, warranty, verified, config_json, pin_hash, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            seller.id,
            seller.slug || seller.id,
            seller.name,
            seller.city || 'Indonesia',
            seller.whatsapp,
            seller.rating || 5.0,
            seller.completedPacks || 0,
            seller.leadTime || '3 hari kerja',
            seller.warranty || 'Garansi rakit 1 bulan',
            seller.verified ? 1 : 0,
            JSON.stringify(seller),
            pinHash,
            now,
          )
          .run()
        const token = await createSessionToken(seller.id, sessionSecretOf(env))
        return json(seller, 201, { 'Set-Cookie': sessionCookieHeader(token, isHttps) })
      }

      // POST /api/quotes -> create customer quote
      if (url.pathname === '/api/quotes' && request.method === 'POST') {
        const body = (await request.json()) as QuoteRecord
        const now = new Date().toISOString()
        await env.DB.prepare(
          `INSERT INTO quotes (code, seller_id, status, customer_name, customer_whatsapp, customer_note, pack_json, cell_json, estimated_total_idr, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            body.code,
            body.sellerId,
            'negotiating_wa',
            body.customerName,
            body.customerWhatsapp,
            body.customerNote || '',
            JSON.stringify(body.pack),
            JSON.stringify(body.cellSnapshot),
            Math.round(body.estimatedTotalIdr),
            now,
            now,
          )
          .run()
        return json(body, 201)
      }

      // POST /api/quotes/:code/fix-price -> seller issues fixed deal price + QRIS bill (authenticated)
      const fixMatch = url.pathname.match(/^\/api\/quotes\/([^/]+)\/fix-price$/)
      if (fixMatch && request.method === 'POST') {
        const code = decodeURIComponent(fixMatch[1])
        const existing = await env.DB.prepare('SELECT * FROM quotes WHERE code = ?').bind(code).first<QuoteRow>()
        if (!existing) return json({ error: 'Quote tidak ditemukan.' }, 404)
        const denied = await requireSellerAuth(request, env, existing.seller_id)
        if (denied) return denied

        const body = (await request.json()) as { fixAmountIdr: number; shippingIdr: number; dealNote: string }
        const total = Math.round(body.fixAmountIdr + (body.shippingIdr || 0))
        const origin = (env.PUBLIC_ORIGIN || url.origin).replace(/\/+$/, '')
        const countRow = await env.DB.prepare('SELECT COUNT(*) as c FROM payments WHERE quote_code = ?')
          .bind(code)
          .first<{ c: number }>()
          .catch(() => ({ c: 0 }))
        const attempt = (countRow?.c ?? 0) + 1
        const payment = await issuePaymentForQuote(env, { code, sellerId: existing.seller_id, totalIdr: total, origin, attempt })

        await env.DB.prepare(
          `UPDATE quotes SET status = 'fix_price_ready', fix_amount_idr = ?, shipping_idr = ?, deal_note = ?, payment_json = ?, updated_at = ? WHERE code = ?`,
        )
          .bind(
            Math.round(body.fixAmountIdr),
            Math.round(body.shippingIdr || 0),
            body.dealNote || '',
            JSON.stringify(payment),
            new Date().toISOString(),
            code,
          )
          .run()

        const sellers = await ensureSeedSellers(env)
        const updated = await env.DB.prepare('SELECT * FROM quotes WHERE code = ?').bind(code).first<QuoteRow>()
        return json(rowToQuote(updated!, sellers))
      }

      // POST /api/quotes/:code/renew-payment -> customer re-issues expired QRIS bill
      const renewMatch = url.pathname.match(/^\/api\/quotes\/([^/]+)\/renew-payment$/)
      if (renewMatch && request.method === 'POST') {
        const code = decodeURIComponent(renewMatch[1])
        const existing = await env.DB.prepare('SELECT * FROM quotes WHERE code = ?').bind(code).first<QuoteRow>()
        if (!existing || existing.fix_amount_idr === null) return json({ error: 'Tagihan belum siap.' }, 400)
        const total = existing.fix_amount_idr + (existing.shipping_idr ?? 0)
        const origin = (env.PUBLIC_ORIGIN || url.origin).replace(/\/+$/, '')
        const countRow = await env.DB.prepare('SELECT COUNT(*) as c FROM payments WHERE quote_code = ?')
          .bind(code)
          .first<{ c: number }>()
          .catch(() => ({ c: 1 }))
        const payment = await issuePaymentForQuote(env, {
          code,
          sellerId: existing.seller_id,
          totalIdr: total,
          origin,
          attempt: (countRow?.c ?? 1) + 1,
        })
        await env.DB.prepare('UPDATE quotes SET payment_json = ?, updated_at = ? WHERE code = ?')
          .bind(JSON.stringify(payment), new Date().toISOString(), code)
          .run()
        const sellers = await ensureSeedSellers(env)
        const updated = await env.DB.prepare('SELECT * FROM quotes WHERE code = ?').bind(code).first<QuoteRow>()
        return json(rowToQuote(updated!, sellers))
      }

      // POST /api/quotes/:code/qc-media -> upload QC photo/video directly to Cloudflare R2 (authenticated)
      const mediaUpMatch = url.pathname.match(/^\/api\/quotes\/([^/]+)\/qc-media$/)
      if (mediaUpMatch && request.method === 'POST') {
        const code = decodeURIComponent(mediaUpMatch[1])
        const existing = await env.DB.prepare('SELECT * FROM quotes WHERE code = ?').bind(code).first<QuoteRow>()
        if (!existing) return json({ error: 'Quote tidak ditemukan.' }, 404)
        const denied = await requireSellerAuth(request, env, existing.seller_id)
        if (denied) return denied
        if (!env.FILES) return json({ error: 'Storage R2 belum aktif.' }, 503)

        const form = await request.formData()
        const file = form.get('file')
        if (!(file instanceof File)) return json({ error: 'File bukti QC tidak ditemukan.' }, 400)
        if (file.size > 15 * 1024 * 1024) return json({ error: 'Ukuran file maksimal 15 MB.' }, 400)
        const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
        const key = `qc/${code.replace(/[^A-Z0-9-]/gi, '')}-${Date.now()}.${ext}`
        await env.FILES.put(key, await file.arrayBuffer(), {
          httpMetadata: { contentType: file.type || 'image/jpeg' },
        })
        const proofUrl = `/api/media/${key}`
        await env.DB.prepare('UPDATE quotes SET qc_proof_url = ?, updated_at = ? WHERE code = ?')
          .bind(proofUrl, new Date().toISOString(), code)
          .run()
        return json({ ok: true, url: proofUrl }, 201)
      }

      // GET /api/media/* -> stream uploaded QC proof from R2
      if (url.pathname.startsWith('/api/media/') && request.method === 'GET') {
        if (!env.FILES) return json({ error: 'Storage tidak tersedia.' }, 404)
        const key = url.pathname.slice('/api/media/'.length)
        const obj = await env.FILES.get(key)
        if (!obj) return new Response('Not found', { status: 404 })
        const headers = new Headers()
        obj.writeHttpMetadata(headers)
        headers.set('Cache-Control', 'public, max-age=31536000, immutable')
        return new Response(obj.body, { headers })
      }

      // POST /api/quotes/:code/progress -> seller updates build/QC/shipping progress (authenticated)
      const progMatch = url.pathname.match(/^\/api\/quotes\/([^/]+)\/progress$/)
      if (progMatch && request.method === 'POST') {
        const code = decodeURIComponent(progMatch[1])
        const existing = await env.DB.prepare('SELECT * FROM quotes WHERE code = ?').bind(code).first<QuoteRow>()
        if (!existing) return json({ error: 'Quote tidak ditemukan.' }, 404)
        const denied = await requireSellerAuth(request, env, existing.seller_id)
        if (denied) return denied

        const body = (await request.json()) as {
          status: QuoteRecord['status']
          trackingNumber?: string | null
          qcProofUrl?: string | null
          qcNote?: string | null
        }
        await env.DB.prepare(
          `UPDATE quotes SET status = ?, tracking_number = ?, qc_proof_url = ?, qc_note = ?, updated_at = ? WHERE code = ?`,
        )
          .bind(
            body.status,
            body.trackingNumber ?? existing.tracking_number,
            body.qcProofUrl ?? existing.qc_proof_url,
            body.qcNote ?? existing.qc_note,
            new Date().toISOString(),
            code,
          )
          .run()
        const sellers = await ensureSeedSellers(env)
        const updated = await env.DB.prepare('SELECT * FROM quotes WHERE code = ?').bind(code).first<QuoteRow>()
        return json(rowToQuote(updated!, sellers))
      }

      // PATCH /api/sellers/:id -> seller updates cell stock, price, or labor rate (authenticated)
      const sellerMatch = url.pathname.match(/^\/api\/sellers\/([^/]+)$/)
      if (sellerMatch && request.method === 'PATCH') {
        const id = decodeURIComponent(sellerMatch[1])
        const denied = await requireSellerAuth(request, env, id)
        if (denied) return denied

        const body = (await request.json()) as {
          cellId?: string
          stockQty?: number
          priceIdr?: number
          serviceKind?: ServiceKind
          perCellFeeIdr?: number
          leadTime?: string
        }
        const sellers = await ensureSeedSellers(env)
        const seller = sellers.find((s) => s.id === id)
        if (!seller) return json({ error: 'Seller tidak ditemukan.' }, 404)

        if (body.cellId && typeof body.stockQty === 'number' && typeof body.priceIdr === 'number') {
          seller.stock[body.cellId] = {
            cellId: body.cellId,
            stockQty: Math.max(0, Math.round(body.stockQty)),
            priceIdr: Math.max(1000, Math.round(body.priceIdr)),
            batchNote: seller.stock[body.cellId]?.batchNote || 'Update stok bengkel',
          }
        }
        if (body.leadTime) seller.leadTime = body.leadTime
        if (body.serviceKind && typeof body.perCellFeeIdr === 'number') {
          seller.services = seller.services.map((svc) =>
            svc.kind === body.serviceKind ? { ...svc, perCellFeeIdr: Math.max(0, Math.round(body.perCellFeeIdr!)) } : svc,
          )
        }

        await env.DB.prepare('UPDATE sellers SET lead_time = ?, config_json = ?, updated_at = ? WHERE id = ?')
          .bind(seller.leadTime, JSON.stringify(seller), new Date().toISOString(), seller.id)
          .run()
        return json({ ok: true, seller })
      }

      // POST /api/payments/webhook -> pay.liostech.id payment status notifications (prefix RK)
      if (url.pathname === '/api/payments/webhook' && request.method === 'POST') {
        if (!verifyInternalToken(request.headers.get('x-internal-token'), env.PAY_INTERNAL_TOKEN)) {
          return json({ error: 'Unauthorized' }, 401)
        }
        const payload = (await request.json()) as {
          event?: string
          order_id?: string
          status?: string
          amount?: number
          currency?: string
        }
        const orderId = payload.order_id || ''
        if (!orderId.startsWith('RK')) return json({ ok: true, ignored: true })

        const now = new Date().toISOString()
        const paid = payload.event === 'payment.completed' || payload.status === 'paid'
        const expired = payload.event === 'payment.expired' || payload.event === 'payment.failed'

        const sellers = await ensureSeedSellers(env)
        const { results } = await env.DB.prepare('SELECT * FROM quotes WHERE payment_json LIKE ?')
          .bind(`%${orderId}%`)
          .all<QuoteRow>()

        for (const row of results) {
          const quote = rowToQuote(row, sellers)
          const p = quote.payment
          if (!p) continue

          if (paid) {
            const received = typeof payload.amount === 'number' ? payload.amount : p.amountIdr
            if (payload.currency && payload.currency !== 'IDR') {
              await env.DB.prepare('UPDATE payments SET anomaly = ?, updated_at = ? WHERE id = ?')
                .bind(`Mata uang ${payload.currency} bukan IDR`, now, p.billId)
                .run()
                .catch(() => {})
              continue
            }
            if (received !== p.amountIdr) {
              await env.DB.prepare('UPDATE payments SET received_amount = ?, anomaly = ?, updated_at = ? WHERE id = ?')
                .bind(received, `Nominal Rp${received} != tagihan Rp${p.amountIdr}`, now, p.billId)
                .run()
                .catch(() => {})
              continue
            }
            if (p.status !== 'paid') {
              p.status = 'paid'
              p.paidAt = now
              await env.DB.prepare(`UPDATE quotes SET status = 'paid_building', payment_json = ?, updated_at = ? WHERE code = ?`)
                .bind(JSON.stringify(p), now, row.code)
                .run()
              await env.DB.prepare(`UPDATE payments SET status = 'paid', paid_at = ?, received_amount = ?, updated_at = ? WHERE id = ?`)
                .bind(now, received, now, p.billId)
                .run()
                .catch(() => {})
              await deductStockOnPaid(env, quote)
            }
          } else if (expired && p.status === 'pending') {
            p.status = 'expired'
            await env.DB.prepare('UPDATE quotes SET payment_json = ?, updated_at = ? WHERE code = ?')
              .bind(JSON.stringify(p), now, row.code)
              .run()
            await env.DB.prepare(`UPDATE payments SET status = 'expired', updated_at = ? WHERE id = ?`)
              .bind(now, p.billId)
              .run()
              .catch(() => {})
          }
        }
        return json({ ok: true })
      }

      return json({ error: 'Not found' }, 404)
    } catch (err) {
      console.error('rakit worker error:', err)
      return json({ error: String(err) }, 500)
    }
  },
}
