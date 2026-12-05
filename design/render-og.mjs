// Renders public/og.png and app icons using headless Brave/Chromium.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = new URL('..', import.meta.url)
const out = (f) => fileURLToPath(new URL(`public/${f}`, root))
const chrome = process.env.CHROME || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'

function snap(url, dest, width, height) {
  execFileSync(
    chrome,
    [
      '--headless=new',
      `--window-size=${width},${height}`,
      '--force-device-scale-factor=1',
      '--hide-scrollbars',
      `--screenshot=${dest}`,
      url,
    ],
    { stdio: 'ignore' },
  )
}

snap(new URL('design/og.html', root).href, out('og.png'), 1200, 630)

const mark = `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><rect x="2" y="2" width="60" height="60" rx="14" fill="#26337C"/><rect x="15" y="20" width="30" height="24" rx="4" fill="none" stroke="#F6E59B" stroke-width="4"/><rect x="47" y="26" width="5" height="12" rx="2" fill="#F6E59B"/><path d="M25 27v10M20 32h10M35 32h6" stroke="#F6E59B" stroke-width="3.2" stroke-linecap="round"/></svg>`
for (const [file, size, pad] of [
  ['apple-touch-icon.png', 180, 0.12],
  ['icon-192.png', 192, 0.1],
  ['icon-512.png', 512, 0.1],
]) {
  const html = `<body style="margin:0;background:#F6E59B;background-image:radial-gradient(rgba(38,51,124,0.12) 1.5px,transparent 1.5px);background-size:${Math.max(10, Math.round(size / 22))}px ${Math.max(10, Math.round(size / 22))}px;display:grid;place-items:center;width:${size}px;height:${size}px"><div style="width:${Math.round(size * (1 - 2 * pad))}px">${mark.replace('<svg', '<svg style="display:block;width:100%;height:auto"')}</div></body>`
  snap(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`, out(file), size, size)
}
console.log('wrote public/og.png and icons')
