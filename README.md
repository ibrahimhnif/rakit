# LiosRakit

Platform perantara (multi-seller marketplace) + builder **3D PBR Battery Pack** untuk penghobi dan bengkel rakit baterai — bagian dari keluarga **liostech.id** (`https://rakit.liostech.id`) dengan desain **Nota Kontan**.

## Fitur Utama

- **Builder 3D PBR Realistis (Three.js + RoomEnvironment IBL):**
  - Mendukung sel silinder (`18650`, `21700`, `26650`, `32700 LiFePO4`), `Prismatic LiFePO4`, `Pouch LiPo`, & **Editor Sel Custom Lengkap** (kimia, dimensi mm, voltase, kapasitas, arus kontinu, IR, berat, warna wrap).
  - 4 model BMS 3D realtime (`JBD Smart`, `Daly Red`, `JK Active`, `Basic PCB`) dengan `S + 1` kabel balance, posisi pasang (`Depan`/`Atas`/`Samping`), rating arus 15–120A, dan LED status aktif.
  - **Multi-Layer (1–3 tingkat)**, mode **Assembled** / **Exploded (0–100%)**, **Panduan Rakit 6 Langkah**, **Editor Bentuk 2D Custom** (preset `Persegi`, `Segitiga E-Bike`, `Bentuk L`), preview **Layar Penuh**, serta ekspor **3D `.GLB`**, **Diagram Wiring (SVG)**, dan **BOM (CSV)**.
- **Perantara Multi-Seller, Auth Bengkel, R2 QC Proof & Pembayaran QRIS:**
  - Filter bengkel berdasarkan **Kota** & **Stok Cukup**, routing bersih `/bengkel/:slug` dan `/pesanan/:code` dengan dynamic Open Graph meta (`noindex` untuk halaman pesanan).
  - **Auth Dashboard Seller**: PIN bengkel (di-hash SHA-256) + session cookie `HttpOnly` HMAC-SHA256 (bengkel demo menggunakan PIN default `1234`).
  - **Upload Bukti Foto/Video QC** langsung ke **Cloudflare R2** (`rakit-files`, maks 15 MB) dan tampil langsung di halaman tracking customer.
  - **Tabel `payments` D1**, fitur **Perbarui QRIS**, dan potong stok otomatis saat webhook `pay.liostech.id` (`prefix RK`) menerima status lunas.
- **Client-Side WebMCP, AI Copilot & Local MCP Relay:**
  - Mendaftarkan 10 tool langsung di `navigator.modelContext` (WebMCP), `window.__RAKIT_MCP__`, `window.postMessage` JSON-RPC 2.0, dan **Local WebSocket Relay** (`ws://127.0.0.1:4789`).
  - Dilengkapi drawer **AI Copilot** (mode parser lokal gratis + dukungan BYOK OpenRouter / OpenAI / Ollama).

## Menggunakan Local WebMCP Relay (Claude Desktop / Cursor / Antigravity)

Script `scripts/mcp-relay.mjs` (zero-dependency, Node 20+) menjembatani MCP host via `stdio` langsung ke tab browser `rakit.liostech.id` yang sedang terbuka:

```json
{
  "mcpServers": {
    "liosrakit": {
      "command": "node",
      "args": ["/path/to/rakit/scripts/mcp-relay.mjs"]
    }
  }
}
```

1. Tambahkan konfigurasi di atas ke `claude_desktop_config.json` atau `.cursor/mcp.json`.
2. Buka `https://rakit.liostech.id`, klik **WebMCP · 10 tools**, lalu klik **Hubungkan ws://127.0.0.1:4789**.
3. Minta AI menyusun baterai, mengubah BMS, atau mencari bengkel termurah — canvas 3D di browser langsung berubah real-time!

## Menjalankan Secara Lokal

```bash
npm install
npm run dev
```

Untuk pengujian penuh dengan Cloudflare Worker + D1 + R2 lokal:

```bash
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run cf:dev
```

## Verifikasi

```bash
npm test
npm run lint
npm run build
```
