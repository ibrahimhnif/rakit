import { DEFAULT_SELLERS } from '../src/core/catalog'
import type { QuotePayment, QuoteRecord, Seller, ServiceKind } from '../src/core/types'
import { buildBillId, createQrisBill, verifyInternalToken } from './pay'

export interface Env {
  ASSETS: Fetcher
  DB: D1Database
  PUBLIC_ORIGIN?: string
  PAY_URL?: string
  PAY_INTERNAL_TOKEN?: string
  SELLER_ADMIN_KEY?: string
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })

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
    payment: row.payment_json ? (JSON.parse(row.payment_json) as QuotePayment) : null,
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request)
    }

    try {
      // GET /api/bootstrap -> sellers + recent quotes
      if (url.pathname === '/api/bootstrap' && request.method === 'GET') {
        const sellers = await ensureSeedSellers(env)
        const { results } = await env.DB.prepare('SELECT * FROM quotes ORDER BY created_at DESC LIMIT 30').all<QuoteRow>()
        return json({ sellers, quotes: results.map((r) => rowToQuote(r, sellers)) })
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

      // POST /api/quotes/:code/fix-price -> seller issues fixed deal price + QRIS bill
      const fixMatch = url.pathname.match(/^\/api\/quotes\/([^/]+)\/fix-price$/)
      if (fixMatch && request.method === 'POST') {
        const code = decodeURIComponent(fixMatch[1])
        const body = (await request.json()) as { fixAmountIdr: number; shippingIdr: number; dealNote: string }
        const total = Math.round(body.fixAmountIdr + (body.shippingIdr || 0))
        const now = new Date().toISOString()
        const origin = (env.PUBLIC_ORIGIN || url.origin).replace(/\/+$/, '')

        let payment: QuotePayment
        if (env.PAY_INTERNAL_TOKEN) {
          const bill = await createQrisBill(env, {
            quoteCode: code,
            amountIdr: total,
            returnUrl: `${origin}/?quote=${encodeURIComponent(code)}`,
          })
          payment = {
            billId: bill.billId,
            status: 'pending',
            amountIdr: total,
            qrCode: bill.paymentCode || '',
            paymentUrl: bill.paymentUrl,
            expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
            paidAt: null,
          }
        } else {
          const billId = buildBillId(code, 1)
          payment = {
            billId,
            status: 'pending',
            amountIdr: total,
            qrCode: `00020101021226660016ID.LIOSTECH.RAKIT01189360050300000898240210${billId}0303UMI5204573253033605407${total}5802ID5914LIOSRAKIT ID6007BANDUNG6304A1B2`,
            paymentUrl: `${env.PAY_URL || 'https://pay.liostech.id'}/q/${billId}`,
            expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
            paidAt: null,
          }
        }

        await env.DB.prepare(
          `UPDATE quotes SET status = 'fix_price_ready', fix_amount_idr = ?, shipping_idr = ?, deal_note = ?, payment_json = ?, updated_at = ? WHERE code = ?`,
        )
          .bind(Math.round(body.fixAmountIdr), Math.round(body.shippingIdr || 0), body.dealNote || '', JSON.stringify(payment), now, code)
          .run()

        const sellers = await ensureSeedSellers(env)
        const updated = await env.DB.prepare('SELECT * FROM quotes WHERE code = ?').bind(code).first<QuoteRow>()
        if (!updated) return json({ error: 'Quote tidak ditemukan.' }, 404)
        return json(rowToQuote(updated, sellers))
      }

      // POST /api/sellers -> register a new seller workshop
      if (url.pathname === '/api/sellers' && request.method === 'POST') {
        const s = (await request.json()) as Seller
        if (!s.id || !s.name || !s.whatsapp) return json({ error: 'Nama bengkel & WA wajib diisi.' }, 400)
        const now = new Date().toISOString()
        await env.DB.prepare(
          `INSERT INTO sellers (id, slug, name, city, whatsapp, rating, completed_packs, lead_time, warranty, verified, config_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            s.id,
            s.slug || s.id,
            s.name,
            s.city || 'Indonesia',
            s.whatsapp,
            s.rating || 5.0,
            s.completedPacks || 0,
            s.leadTime || '3 hari kerja',
            s.warranty || 'Garansi rakit 1 bulan',
            s.verified ? 1 : 0,
            JSON.stringify(s),
            now,
          )
          .run()
        return json(s, 201)
      }

      // POST /api/quotes/:code/progress -> seller updates build/QC/shipping progress, tracking number & QC proof
      const progMatch = url.pathname.match(/^\/api\/quotes\/([^/]+)\/progress$/)
      if (progMatch && request.method === 'POST') {
        const code = decodeURIComponent(progMatch[1])
        const body = (await request.json()) as {
          status: QuoteRecord['status']
          trackingNumber?: string | null
          qcProofUrl?: string | null
          qcNote?: string | null
        }
        const existing = await env.DB.prepare('SELECT * FROM quotes WHERE code = ?').bind(code).first<QuoteRow>()
        if (!existing) return json({ error: 'Quote tidak ditemukan.' }, 404)
        const now = new Date().toISOString()
        const mergedNote = body.qcNote ? `${existing.deal_note || ''}\n[QC] ${body.qcNote}`.trim() : existing.deal_note
        await env.DB.prepare(
          `UPDATE quotes SET status = ?, tracking_number = ?, deal_note = ?, updated_at = ? WHERE code = ?`,
        )
          .bind(body.status, body.trackingNumber ?? existing.tracking_number, mergedNote, now, code)
          .run()
        const sellers = await ensureSeedSellers(env)
        const updated = await env.DB.prepare('SELECT * FROM quotes WHERE code = ?').bind(code).first<QuoteRow>()
        return json(rowToQuote(updated!, sellers))
      }

      // PATCH /api/sellers/:id -> seller updates cell stock, price, or labor rate
      const sellerMatch = url.pathname.match(/^\/api\/sellers\/([^/]+)$/)
      if (sellerMatch && request.method === 'PATCH') {
        const id = decodeURIComponent(sellerMatch[1])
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
        const payload = (await request.json()) as { event?: string; order_id?: string; status?: string }
        const orderId = payload.order_id || ''
        if (!orderId.startsWith('RK')) return json({ ok: true, ignored: true })

        const paid = payload.event === 'payment.completed' || payload.status === 'paid'
        if (paid) {
          const { results } = await env.DB.prepare('SELECT code, payment_json FROM quotes WHERE payment_json LIKE ?')
            .bind(`%${orderId}%`)
            .all<{ code: string; payment_json: string }>()
          const now = new Date().toISOString()
          for (const row of results) {
            const p = JSON.parse(row.payment_json) as QuotePayment
            p.status = 'paid'
            p.paidAt = now
            await env.DB.prepare(`UPDATE quotes SET status = 'paid_building', payment_json = ?, updated_at = ? WHERE code = ?`)
              .bind(JSON.stringify(p), now, row.code)
              .run()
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
