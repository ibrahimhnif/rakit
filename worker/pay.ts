// Client for central Liostech payment router (pay.liostech.id), routing Rakit webhooks by "RK" prefix.

export const DEFAULT_PAY_URL = 'https://pay.liostech.id'
export const BILL_PREFIX = 'RK'
export const BILL_TTL_HOURS = 24

export interface PayEnv {
  PAY_URL?: string
  PAY_INTERNAL_TOKEN?: string
}

export interface GatewayBill {
  billId: string
  paymentCode: string | null
  paymentUrl: string | null
  providerRef: string | null
}

export const buildBillId = (quoteCode: string, attempt = 1): string =>
  `${BILL_PREFIX}${quoteCode.replace(/[^A-Z0-9]/gi, '').toUpperCase()}-${attempt}`

export function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export function verifyInternalToken(header: string | null, secret: string | undefined): boolean {
  if (!header || !secret) return false
  return timingSafeEqualStr(header, secret)
}

export async function createQrisBill(
  env: PayEnv,
  args: { quoteCode: string; amountIdr: number; returnUrl: string; attempt?: number },
  fetchImpl: typeof fetch = fetch,
): Promise<GatewayBill> {
  const billId = buildBillId(args.quoteCode, args.attempt ?? 1)
  if (!Number.isSafeInteger(args.amountIdr) || args.amountIdr <= 0) {
    throw new Error('Nominal tagihan harus bilangan bulat > 0.')
  }
  if (!env.PAY_INTERNAL_TOKEN) {
    throw new Error('PAY_INTERNAL_TOKEN belum dikonfigurasi.')
  }
  const base = (env.PAY_URL || DEFAULT_PAY_URL).replace(/\/+$/, '')
  const res = await fetchImpl(`${base}/payments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${env.PAY_INTERNAL_TOKEN}`,
    },
    body: JSON.stringify({
      order_id: billId,
      amount: args.amountIdr,
      currency: 'IDR',
      payment_method_type_code: 'QRIS',
      expires_in_hours: BILL_TTL_HOURS,
      success_return_url: args.returnUrl,
      cancel_return_url: args.returnUrl,
    }),
  })
  if (!res.ok) throw new Error(`pay.liostech.id menolak permintaan (HTTP ${res.status})`)
  const raw = (await res.json()) as { data?: Record<string, unknown> } & Record<string, unknown>
  const d = raw.data && typeof raw.data === 'object' ? raw.data : raw
  return {
    billId,
    paymentCode: typeof d.payment_code === 'string' ? d.payment_code : null,
    paymentUrl: typeof d.payment_link_url === 'string' ? d.payment_link_url : null,
    providerRef: typeof d.payment_id === 'string' ? d.payment_id : typeof d.id === 'string' ? d.id : null,
  }
}
