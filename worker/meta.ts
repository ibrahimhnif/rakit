// Dynamic Open Graph & SEO <head> rewriting for /bengkel/:slug and /pesanan/:code.
import type { Seller } from '../src/core/types'

export interface PageMeta {
  title: string
  description: string
  url: string
  image: string
  robots: string
}

export function resolvePageMeta(origin: string, pathname: string, sellers: Seller[]): PageMeta {
  const cleanOrigin = origin.replace(/\/+$/, '')
  const bengkelMatch = pathname.match(/^\/bengkel\/([^/]+)\/?$/)
  if (bengkelMatch) {
    const slug = decodeURIComponent(bengkelMatch[1])
    const seller = sellers.find((s) => s.slug === slug || s.id === slug)
    if (seller) {
      const readyCount = Object.values(seller.stock).filter((st) => st.stockQty > 0).length
      return {
        title: `${seller.name} (${seller.city}) · LiosRakit`,
        description: `Rakit & servis baterai custom di ${seller.name}. ${readyCount} tipe sel ready stok, estimasi ${seller.leadTime}, ${seller.warranty}.`,
        url: `${cleanOrigin}/bengkel/${encodeURIComponent(seller.slug)}`,
        image: `${cleanOrigin}/og.png`,
        robots: 'index, follow',
      }
    }
  }

  const orderMatch = pathname.match(/^\/pesanan\/([^/]+)\/?$/)
  if (orderMatch) {
    const code = decodeURIComponent(orderMatch[1]).toUpperCase()
    return {
      title: `Status Quote #${code} · LiosRakit`,
      description: 'Pantau status negosiasi WhatsApp, nilai fix, pembayaran QRIS, dan bukti tes QC pesanan baterai custommu.',
      url: `${cleanOrigin}/pesanan/${encodeURIComponent(code)}`,
      image: `${cleanOrigin}/og.png`,
      robots: 'noindex, nofollow',
    }
  }

  return {
    title: 'LiosRakit · Perantara Rakit & Servis Baterai Custom 3D',
    description:
      'Rancang pack baterai 3D realistis dengan model BMS realtime, cek stok sel bengkel, estimasi nikel & jasa rakit, nego via WhatsApp, dan bayar nilai fix lewat perantara Rakit.',
    url: `${cleanOrigin}/`,
    image: `${cleanOrigin}/og.png`,
    robots: 'index, follow',
  }
}

export function rewriteHtmlHead(res: Response, meta: PageMeta): Response {
  const out = new HTMLRewriter()
    .on('title', { element: (el) => void el.setInnerContent(meta.title) })
    .on('meta[name="description"]', { element: (el) => void el.setAttribute('content', meta.description) })
    .on('meta[property="og:title"]', { element: (el) => void el.setAttribute('content', meta.title) })
    .on('meta[property="og:description"]', { element: (el) => void el.setAttribute('content', meta.description) })
    .on('meta[property="og:url"]', { element: (el) => void el.setAttribute('content', meta.url) })
    .on('meta[property="og:image"]', { element: (el) => void el.setAttribute('content', meta.image) })
    .on('meta[name="twitter:title"]', { element: (el) => void el.setAttribute('content', meta.title) })
    .on('meta[name="twitter:description"]', { element: (el) => void el.setAttribute('content', meta.description) })
    .on('meta[name="twitter:image"]', { element: (el) => void el.setAttribute('content', meta.image) })
    .transform(res)

  const headers = new Headers(out.headers)
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate')
  if (meta.robots.startsWith('noindex')) headers.set('X-Robots-Tag', meta.robots)
  return new Response(out.body, { status: out.status, headers })
}
