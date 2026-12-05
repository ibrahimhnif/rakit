# LiosRakit

Platform perantara (multi-seller marketplace) + builder **3D PBR Battery Pack** untuk penghobi dan bengkel rakit baterai — bagian dari keluarga **liostech.id** dengan desain **Nota Kontan**.

## Fitur Utama

- **Builder 3D PBR Realistis (Three.js + RoomEnvironment IBL):**
  - Mendukung sel silinder (`18650`, `21700`, `26650`, `32700 LiFePO4`) & `Prismatic LiFePO4` + tambah sel custom.
  - Label wrap PVC prosedural per sel, ring isolator fishpaper hijau, holder ABS, strip nikel brushed + titik spot-weld (atau busbar tembaga), BMS finned + kabel balance berwarna, konektor XT60/XT90 pin emas, serta PVC heat-shrink wrap transparan.
  - Mode **Assembled**, **Exploded (0–100%)**, **Panduan Rakit 6 Langkah**, **Editor Bentuk 2D Custom**, dan ekspor **Diagram Wiring (SVG)** + **BOM (CSV)**.
- **Perantara Multi-Seller & Alur Quote → WhatsApp → Nilai Fix → Bayar:**
  - Customer membandingkan bengkel/seller berdasarkan **stok sel real-time**, tarif jasa (**Rakit Baru**, **Repack**, **Servis BMS**, **Tes QC**), dan estimasi total.
  - Seller mengelola stok sel, harga, tarif jasa, dan menerbitkan **Nota Nilai Fix + Ongkir + Catatan Deal WA** lengkap dengan **QRIS** (siap terhubung ke `pay.liostech.id` dengan prefix `RK`).
- **Client-Side WebMCP & AI Copilot:**
  - Mendaftarkan 10 tool langsung di `navigator.modelContext` (WebMCP), `window.__RAKIT_MCP__`, dan `window.postMessage` JSON-RPC 2.0.
  - Dilengkapi drawer **AI Copilot** (mode parser lokal gratis + dukungan BYOK OpenRouter / OpenAI / Ollama).

## Menjalankan Secara Lokal

```bash
npm install
npm run dev
```

Untuk pengujian penuh dengan Cloudflare Worker + D1 lokal:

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
