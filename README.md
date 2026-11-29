# JogjaTrans

Layanan rental mobil dan motor di Daerah Istimewa Yogyakarta, dikembangkan untuk proyek kelompok mata kuliah **Interoperabilitas Lanjut — Itinerary Yogyakarta**, Magister Teknologi Informasi, Universitas Gadjah Mada.

**Akses aplikasi:** [JogjaTrans](https://jogjatrans-service.jogjawisata.workers.dev) · [Health](https://jogjatrans-service.jogjawisata.workers.dev/api/v1/health) · [CRS](https://jogjatrans-service.jogjawisata.workers.dev/api/v1/semantic) · [OpenAPI](https://jogjatrans-service.jogjawisata.workers.dev/api/openapi.json)

[![Verify and deploy](https://github.com/FaridAzis/jogjatrans-service/actions/workflows/deploy.yml/badge.svg)](https://github.com/FaridAzis/jogjatrans-service/actions/workflows/deploy.yml)

## Fitur

- Katalog 70 model mobil dan 30 model motor, dengan filter kategori, merek, harga, dan periode sewa.
- Reservasi mobil lepas kunci atau dengan sopir, serta motor lepas kunci.
- Perhitungan biaya dan stok berdasarkan tanggal sewa; tanggal awal dan akhir rental dihitung inklusif.
- Cek Booking dengan kode reservasi dan nomor HP pemesan.
- Pilihan tunai, transfer, atau QRIS saat serah terima. Staf mencatat dana yang telah diterima, bukan memproses pembayaran online.
- Dashboard Staf untuk mengelola reservasi, status pembayaran, dan stok.
- Pilihan hotel dan wisata berdasarkan wilayah DIY, melalui katalog mitra.
- Tautan langsung ke hotel atau destinasi yang dipilih, termasuk dari halaman Cek Booking.

## Arsitektur

| Lapisan | Teknologi |
| --- | --- |
| Antarmuka | HTML, CSS, JavaScript |
| Backend | Rust, worker-rs, WebAssembly |
| Penyimpanan | Cloudflare D1 (SQLite) |
| Hosting | Cloudflare Workers |
| CI/CD | GitHub Actions, Wrangler |
| Pertukaran data | REST/JSON, CRS v0.1.1 |

```mermaid
flowchart LR
    U[Pengguna] --> JT[JogjaTrans]
    S[Staf] --> JT
    JT --> D[(D1 JogjaTrans)]
    JT -->|GET katalog| H[JogjaStay]
    JT -->|GET katalog| W[Wisata Jogja]
    U -->|Pesan kamar| H
    U -->|Pesan tiket| W
    I[Itinerary] -->|API transport| JT
    I --> H
    I --> W
```

JogjaTrans, [JogjaStay](https://jogjastay-hotel-service.jogjawisata.workers.dev), dan [Wisata Jogja](https://jogjawisata-service.vercel.app) tetap memiliki proses bisnis serta basis data masing-masing. Katalog mitra dibaca melalui API. Common Representational System (CRS) mendefinisikan identitas sumber daya, wilayah, satuan harga, serta padanan status.

**Koreografi:** sesudah memesan kendaraan, pelanggan dapat menyimpan pilihan satu hotel dan maksimal tiga destinasi wisata. Tautan membawa ID layanan dan konteks tanggal ke penyedia; JogjaTrans tidak membuat booking atau pembayaran mitra.

**Orkestrasi:** Itinerary merupakan aplikasi tersendiri untuk koordinasi perjalanan lintas penyedia. API transport yang lama dipertahankan agar konsumen tidak perlu mengubah kontrak pemesanan yang sudah digunakan. Menu Paket Bundling dan tautan pada pilihan tambahan membuka [JogjaTrip](https://jogjatrip-itinerary.azzahraghania110.workers.dev/); pengguna memilih menu Paket Bundling di aplikasi tujuan. Reservasi yang sudah tercatat tidak diimpor atau dibuat ulang secara otomatis.

## API

| Metode | Endpoint | Kegunaan |
| --- | --- | --- |
| GET | `/api/v1/health` | Pemeriksaan layanan |
| GET | `/api/v1/semantic` | Kamus CRS v0.1.1 |
| GET | `/api/v1/regions` | Wilayah DIY |
| GET | `/api/v1/rentals/vehicles` | Katalog dan ketersediaan kendaraan |
| GET | `/api/v1/rentals/vehicles/{id}` | Detail kendaraan |
| POST | `/api/v1/rentals/bookings` | Reservasi rental |
| POST | `/api/v1/rentals/lookup` | Ringkasan rental dengan kode booking dan nomor HP |
| POST | `/api/v1/rentals/bookings/{id}/options` | Simpan pilihan mitra dan metode pembayaran dengan token internal |
| GET | `/api/v1/integrations/hotels?city=Sleman` | Katalog JogjaStay |
| GET | `/api/v1/integrations/wisata?region=Sleman` | Katalog Wisata Jogja |
| GET/POST | `/api/v1/transport/*` | Kontrak perjalanan untuk konsumen lama |
| GET/POST | `/api/v1/staff/*` | Operasional staf yang terautentikasi |

Spesifikasi lengkap endpoint publik: [OpenAPI JSON](web/openapi.json). Kontrak konsumen Itinerary: [API_KONTRAK_ITINERARY.md](API_KONTRAK_ITINERARY.md).

## Struktur repository

```text
src/                 Backend Rust dan pengelolaan reservasi
web/                 Antarmuka, katalog kendaraan, OpenAPI
db/                  Skema D1 yang dapat diterapkan ulang
tests/               Tes kontrak, SQL, browser, smoke API
tools/               Utilitas pengelolaan katalog
docs/                Dokumentasi integrasi dan riwayat audit
.github/workflows/   Pengujian dan deployment
crs-vocabulary.json  Kamus CRS v0.1.1
wrangler.toml        Konfigurasi Worker dan binding
```

## Pengembangan dan deployment

Prasyarat: Node.js 22+, Rust stable dengan target `wasm32-unknown-unknown`, dan `worker-build` 0.8.7.

```bash
npm install
rustup target add wasm32-unknown-unknown
cargo install worker-build --version 0.8.7 --locked
npm run test:frontend
npm run test:contract
cargo check --target wasm32-unknown-unknown
npm run build
npx wrangler d1 execute jogjatrans-db --local --file=db/schema.sql
npm run dev
```

Deployment produksi dilakukan melalui workflow `deploy.yml` pada branch `main`. GitHub Actions membutuhkan secret `CLOUDFLARE_API_TOKEN` dan `CLOUDFLARE_ACCOUNT_ID`. Skema D1 diterapkan tanpa reset reservasi. Jangan menyimpan kredensial pada repository.

Kontak WhatsApp publik hanya boleh diaktifkan dengan nomor layanan yang terverifikasi pada konfigurasi frontend. Akses staf menggunakan kredensial yang dikonfigurasi pada Worker, bukan akun bawaan.

## Validasi

```bash
npm run test:frontend
npm run test:contract
BASE_URL=https://jogjatrans-service.jogjawisata.workers.dev node tests/crs-smoke.mjs
```

Workflow juga memeriksa sumber katalog Hotel di lima wilayah DIY, tampilan katalog, alur pemesanan, Cek Booking, dan dashboard staf melalui Chromium. Tes browser menggunakan respons tiruan untuk operasi tulis agar tidak membuat pesanan atau mengubah pembayaran pelanggan sungguhan.

Script `tests/rental-smoke.mjs` membuat satu booking fixture pada D1 lokal disposable; menolak URL non-loopback. Script `tests/smoke.mjs` dapat membuat reservasi; gunakan hanya pada lingkungan uji yang diotorisasi. Detail pembatalan manual dan kontrak Saga tersedia di [API_KONTRAK_ITINERARY.md](API_KONTRAK_ITINERARY.md).

## Batasan implementasi

- Data kendaraan, stok, dan tarif merupakan data prototipe akademik, bukan inventaris perusahaan rental komersial. Katalog dan booking rental menandai harga sebagai `SIMULATED` (`simulation: true`).
- Status pembayaran rental `unpaid` atau `paid` merepresentasikan pencatatan penerimaan dana secara manual. Alur perjalanan lama menggunakan `not_applicable`. Tidak ada payment gateway atau transfer uang yang diproses oleh aplikasi.
- Hotel/wisata yang tersimpan adalah pilihan pelanggan, bukan reservasi pada mitra. Ketersediaan kamar, tiket, harga akhir, dan pembayaran ditangani penyedia.
- Tautan Wisata membuka detail destinasi. Tanggal dikirim sebagai konteks, tetapi pengisian otomatis tanggal bergantung pada aplikasi Wisata. Hotel menerima ID serta tanggal menginap.
- CRS v0.1.1 dipertahankan demi kompatibilitas. Sinkronisasi seluruh repositori dan pengujian orkestrasi Itinerary merupakan tanggung jawab integrasi tim.

## Dokumentasi

- [Kontrak tautan mitra](docs/PROVIDER_DEEP_LINK_CONTRACT.md)
- [Audit CRS](docs/CRS_SYNC_AUDIT_2026-11-23.md)
- [Kontrak API Itinerary](API_KONTRAK_ITINERARY.md)

Proyek akademik, 2026.
