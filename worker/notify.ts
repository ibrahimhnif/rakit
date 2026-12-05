// Outbound workshop notifications (Discord/Slack/n8n/Custom HTTPS Webhook + optional Telegram Bot API).
import type { Seller } from '../src/core/types'

export interface NotifyEvent {
  type: 'quote_created' | 'payment_paid' | 'delivery_confirmed' | 'test'
  title: string
  message: string
  quoteCode?: string
  url?: string
}

export function isSafeWebhookUrl(raw: string | null | undefined): boolean {
  if (!raw) return false
  try {
    const u = new URL(raw.trim())
    if (u.protocol !== 'https:') return false
    const host = u.hostname.toLowerCase()
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.startsWith('169.254.')
    ) {
      return false
    }
    return true
  } catch {
    return false
  }
}

export async function dispatchSellerNotification(
  seller: Seller,
  event: NotifyEvent,
  telegramBotToken?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ sent: boolean; channels: string[]; errors: string[] }> {
  const channels: string[] = []
  const errors: string[] = []
  const summaryLine = `**[LiosRakit] ${event.title}**\n${event.message}${event.url ? `\n${event.url}` : ''}`

  if (seller.notifyWebhookUrl && isSafeWebhookUrl(seller.notifyWebhookUrl)) {
    try {
      const res = await fetchImpl(seller.notifyWebhookUrl.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // Compatible with Discord (`content`), Slack (`text`), and n8n/custom (`rakit`)
          content: summaryLine,
          text: summaryLine,
          rakit: {
            sellerId: seller.id,
            sellerName: seller.name,
            ...event,
            timestamp: new Date().toISOString(),
          },
        }),
      })
      if (res.ok) channels.push('webhook')
      else errors.push(`Webhook HTTP ${res.status}`)
    } catch (err) {
      errors.push(`Webhook error: ${String(err)}`)
    }
  }

  if (seller.telegramChatId && telegramBotToken) {
    try {
      const res = await fetchImpl(`https://api.telegram.org/bot${telegramBotToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: seller.telegramChatId.trim(),
          text: `[LiosRakit] ${event.title}\n\n${event.message}${event.url ? `\n\n${event.url}` : ''}`,
          disable_web_page_preview: true,
        }),
      })
      if (res.ok) channels.push('telegram')
      else errors.push(`Telegram HTTP ${res.status}`)
    } catch (err) {
      errors.push(`Telegram error: ${String(err)}`)
    }
  }

  return { sent: channels.length > 0, channels, errors }
}
