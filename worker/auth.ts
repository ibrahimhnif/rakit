// Seller PIN hashing + HMAC-SHA256 HttpOnly session cookies for Cloudflare Workers (Web Crypto).
import { timingSafeEqualStr } from './pay'

export const SESSION_COOKIE = 'rakit_seller_session'
const SESSION_TTL_SEC = 60 * 60 * 24 * 7 // 7 days

const enc = new TextEncoder()

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function toB64Url(str: string): string {
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromB64Url(b64: string): string {
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4))
  return atob(b64.replace(/-/g, '+').replace(/_/g, '/') + pad)
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const data = enc.encode(`rakit-pin:${salt}:${pin.trim()}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return toHex(digest)
}

export async function verifyPin(pin: string, salt: string, storedHash: string | null): Promise<boolean> {
  if (!storedHash) {
    // Seed/demo workshops default to PIN "1234" until changed by owner
    return pin.trim() === '1234'
  }
  const actual = await hashPin(pin, salt)
  return timingSafeEqualStr(actual, storedHash)
}

async function signPayload(payloadB64: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payloadB64))
  return toHex(sig)
}

export interface SellerSession {
  sellerId: string
  exp: number
}

export async function createSessionToken(sellerId: string, secret: string): Promise<string> {
  const payload: SellerSession = { sellerId, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC }
  const b64 = toB64Url(JSON.stringify(payload))
  const sig = await signPayload(b64, secret)
  return `${b64}.${sig}`
}

export async function verifySessionToken(token: string | null, secret: string): Promise<SellerSession | null> {
  if (!token) return null
  const [b64, sig] = token.split('.')
  if (!b64 || !sig) return null
  const expected = await signPayload(b64, secret)
  if (!timingSafeEqualStr(sig, expected)) return null
  try {
    const parsed = JSON.parse(fromB64Url(b64)) as SellerSession
    if (!parsed.sellerId || typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) return null
    return parsed
  } catch {
    return null
  }
}

export function readCookie(request: Request, name: string): string | null {
  const raw = request.headers.get('Cookie') || ''
  for (const part of raw.split(';')) {
    const [k, ...rest] = part.trim().split('=')
    if (k === name) return decodeURIComponent(rest.join('='))
  }
  return null
}

export function sessionCookieHeader(token: string, secure: boolean): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SEC}${secure ? '; Secure' : ''}`
}

export function clearSessionCookieHeader(secure: boolean): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`
}
