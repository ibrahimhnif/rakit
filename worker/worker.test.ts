import { describe, expect, it } from 'vitest'
import { DEFAULT_SELLERS } from '../src/core/catalog'
import { createSessionToken, hashPin, readCookie, SESSION_COOKIE, sessionCookieHeader, verifyPin, verifySessionToken } from './auth'
import { resolvePageMeta } from './meta'
import { dispatchSellerNotification, isSafeWebhookUrl } from './notify'
import { buildBillId, createQrisBill, verifyInternalToken } from './pay'

describe('pay.liostech.id Rakit gateway client', () => {
  it('prefixes bill IDs with RK for router webhook matching', () => {
    expect(buildBillId('RK-4821', 1)).toBe('RKRK4821-1')
    expect(buildBillId('ab12', 2)).toBe('RKAB12-2')
  })

  it('verifies internal webhook tokens safely', () => {
    expect(verifyInternalToken('secret-123', 'secret-123')).toBe(true)
    expect(verifyInternalToken('wrong', 'secret-123')).toBe(false)
    expect(verifyInternalToken(null, 'secret-123')).toBe(false)
    expect(verifyInternalToken('secret-123', undefined)).toBe(false)
  })

  it('creates QRIS bill against pay.liostech.id endpoint', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          data: {
            payment_id: 'pay_999',
            payment_code: '000201QRISDATA',
            payment_link_url: 'https://pay.liostech.id/q/RKRK4821-1',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    const res = await createQrisBill(
      { PAY_URL: 'https://pay.liostech.id', PAY_INTERNAL_TOKEN: 'tok' },
      { quoteCode: 'RK-4821', amountIdr: 3280000, returnUrl: 'https://rakit.liostech.id/?quote=RK-4821' },
      mockFetch,
    )
    expect(res).toEqual({
      billId: 'RKRK4821-1',
      paymentCode: '000201QRISDATA',
      paymentUrl: 'https://pay.liostech.id/q/RKRK4821-1',
      providerRef: 'pay_999',
    })
  })
})

describe('seller PIN auth & HMAC session cookies', () => {
  it('verifies default demo PIN 1234 when pin_hash is null and salted SHA-256 hash when set', async () => {
    expect(await verifyPin('1234', 'voltcraft-bdg', null)).toBe(true)
    expect(await verifyPin('9999', 'voltcraft-bdg', null)).toBe(false)

    const h = await hashPin('8821', 'energilab')
    expect(await verifyPin('8821', 'energilab', h)).toBe(true)
    expect(await verifyPin('1234', 'energilab', h)).toBe(false)
  })

  it('signs and verifies HMAC session tokens and rejects tampered tokens', async () => {
    const token = await createSessionToken('voltcraft-bdg', 'test-secret')
    const session = await verifySessionToken(token, 'test-secret')
    expect(session?.sellerId).toBe('voltcraft-bdg')
    expect(await verifySessionToken(`${token}tampered`, 'test-secret')).toBeNull()
    expect(await verifySessionToken(token, 'wrong-secret')).toBeNull()

    const hdr = sessionCookieHeader(token, true)
    expect(hdr).toContain(`${SESSION_COOKIE}=`)
    expect(hdr).toContain('HttpOnly')
    expect(hdr).toContain('Secure')

    const req = new Request('https://rakit.liostech.id/', { headers: { Cookie: hdr.split(';')[0] } })
    expect(readCookie(req, SESSION_COOKIE)).toBe(token)
  })
})

describe('dynamic OG meta routing', () => {
  it('resolves workshop-specific OG meta for /bengkel/:slug', () => {
    const meta = resolvePageMeta('https://rakit.liostech.id', '/bengkel/voltcraft-bandung', DEFAULT_SELLERS)
    expect(meta.title).toContain('VoltCraft')
    expect(meta.title).toContain('Bandung')
    expect(meta.url).toBe('https://rakit.liostech.id/bengkel/voltcraft-bandung')
    expect(meta.robots).toBe('index, follow')
  })

  it('marks /pesanan/:code as noindex, nofollow', () => {
    const meta = resolvePageMeta('https://rakit.liostech.id', '/pesanan/rk-4821', DEFAULT_SELLERS)
    expect(meta.title).toContain('#RK-4821')
    expect(meta.robots).toBe('noindex, nofollow')
  })
})

describe('seller webhook & Telegram notifications', () => {
  it('blocks non-HTTPS and private/loopback webhook URLs against SSRF', () => {
    expect(isSafeWebhookUrl('https://discord.com/api/webhooks/123/abc')).toBe(true)
    expect(isSafeWebhookUrl('http://discord.com/api/webhooks/123/abc')).toBe(false)
    expect(isSafeWebhookUrl('https://127.0.0.1/hook')).toBe(false)
    expect(isSafeWebhookUrl('https://localhost:8080/hook')).toBe(false)
    expect(isSafeWebhookUrl('https://192.168.1.5/hook')).toBe(false)
  })

  it('dispatches formatted payload to configured webhook & Telegram channels', async () => {
    const calls: string[] = []
    const mockFetch: typeof fetch = async (input) => {
      calls.push(String(input))
      return new Response('ok', { status: 200 })
    }
    const seller = {
      ...DEFAULT_SELLERS[0],
      notifyWebhookUrl: 'https://hooks.example.com/rakit',
      telegramChatId: '987654321',
    }
    const res = await dispatchSellerNotification(
      seller,
      { type: 'quote_created', title: 'Quote #RK-99', message: 'Test', quoteCode: 'RK-99' },
      'bot-token',
      mockFetch,
    )
    expect(res.sent).toBe(true)
    expect(res.channels).toEqual(['webhook', 'telegram'])
    expect(calls).toHaveLength(2)
  })
})
