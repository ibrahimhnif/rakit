import { describe, expect, it } from 'vitest'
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
