# JogjaTrans — Transport Service

**Bahasa backend: Rust · Platform: Cloudflare Workers · Database: Cloudflare D1.**

Aplikasi ini melanjutkan fitur dan kontrak API prototipe `JogjaTrans_Go_MVP`, bukan proyek Transport yang berbeda. Backend Go lama tetap disimpan sebagai arsip acuan. Halaman dan interaksi dari prototipe Go dipertahankan; hanya implementasi backend/penyimpanan yang dipindahkan agar dapat berjalan di Cloudflare.

**Tujuan:** menyediakan pencarian transportasi dan reservasi simulasi DIY, lalu interoperabilitas langsung dengan dua aplikasi lain:

- Hotel: https://jogjastay-hotel-service.jogjawisata.workers.dev
- Wisata: https://wisata-jogja-ten.vercel.app

**Batasan akademik:** kendaraan, kuota, tarif dan booking Transport merupakan simulasi. Katalog Hotel/Wisata dari partner adalah data live melalui API masing-masing, bukan hardcode. Memilih hotel/wisata di JogjaTrans tidak otomatis memesan hotel/tiket; tidak ada pembayaran nyata. Harga rute berdasar perbedaan urutan wilayah administratif sesuai MVP Go, **bukan tarif perjalanan riil atau jarak geografis**.

## Fitur

1. Lima wilayah DIY dengan padanan kode `kabupaten-sleman` dan sebagainya.
2. Pilihan Shuttle Bersama, Mobil Privat, Minibus Privat; estimasi tarif, kapasitas, dan kuota.
3. Booking simulasi dalam D1, pencegahan kuota berlebih secara atomik.
4. `Idempotency-Key` agar retry pemesanan tidak membuat duplikat.
5. Akses ulang booking memakai kode ID + token privat.
6. Backend mengambil hotel JogjaStay & destinasi Wisata Jogja secara live.
7. Antarmuka browser dan OpenAPI JSON untuk tim Itinerary.
8. Workflow deploy otomatis GitHub Actions → Cloudflare pada setiap push `main` setelah setup pertama.

## Kontrak API yang dipertahankan

| Metode | Endpoint | Fungsi |
|---|---|---|
| GET | `/health` | Status JogjaTrans |
| GET | `/api/v1/regions` | Lima wilayah DIY |
| GET | `/api/v1/transport/options?origin=Sleman&destination=Bantul&date=YYYY-MM-DD&passengers=2` | Cari pilihan dan kuota |
| GET | `/api/v1/transport/options/CAR` | Detail kategori kendaraan |
| POST | `/api/v1/transport/bookings` | Catat booking demo (header `Idempotency-Key`) |
| GET | `/api/v1/transport/bookings/TR-...` | Cek booking (header `X-Booking-Token`) |
| GET | `/api/v1/integrations/hotels?city=Sleman` | Katalog live Hotel |
| GET | `/api/v1/integrations/wisata?region=Sleman` | Katalog live Wisata |
| GET | `/api/openapi.json` | Spesifikasi OpenAPI |

Contoh pembuatan booking:

```http
POST /api/v1/transport/bookings
Content-Type: application/json
Idempotency-Key: unique-transport-booking-2026-0001

{"optionId":"CAR","origin":"Sleman","destination":"Bantul","travelDate":"2026-12-01","passengers":2,"customerName":"Pengunjung Demo"}
```

**Tidak ada token partner Hotel/Wisata diperlukan untuk GET publik**. Kode akses privat Booking Transport dihasilkan server dan hanya diberikan saat sukses membuat booking atau retry menggunakan idempotency key yang sama.

## Deployment tanpa instal Rust di MacBook

**Tujuan alurnya: VS Code → `git push` → GitHub Actions memasang Rust, menguji, mengelola schema D1, dan mengirim Worker → Cloudflare.**

Pekerjaan awal satu kali, dengan akses akun milik pengguna:

1. Buat repository kosong GitHub `jogjatrans-service` **terpisah dari JogjaStay** dan masukkan isi direktori ini. Bisa dibantu ChatGPT lewat konektor GitHub jika repository sudah dibuat/diotorisasi.
2. Buka Cloudflare → Workers & Pages → D1 → Create database, nama **`jogjatrans-db`** (jangan memakai database Hotel). Catat database ID yang diperlihatkan di dashboard.
3. Buat Cloudflare API Token dengan izin minimum yang dibutuhkan untuk deploy Workers dan menjalankan D1. **Jangan masukkan token ini di chat atau source code.** Simpan hanya pada GitHub repository secrets.
4. ID database JogjaTrans sudah ditetapkan di `wrangler.toml`. Di GitHub → repository → Settings → Secrets and variables → Actions → New repository secret, isi:
   - `CLOUDFLARE_API_TOKEN` (Cloudflare API Token, jangan dibagikan di chat)
   - `CLOUDFLARE_ACCOUNT_ID` (Cloudflare Account ID)
5. Setelah kedua secret tersimpan, push perubahan ke `main`. Workflow `.github/workflows/deploy.yml` akan kompilasi Rust pada GitHub, menguji frontend/kontrak, mengeksekusi `db/schema.sql` secara **idempotent tanpa menghapus data**, lalu `wrangler deploy`.
6. Cloudflare menampilkan URL Worker publik setelah deployment berhasil. **URL belum bisa diketahui sebelum akun benar-benar deploy**. Salin URL asli itu kepada tim Itinerary.

**Jangan menjalankan GitHub Actions sebelum secret dan D1 ID siap** — build dapat berjalan tetapi tahap deploy akan gagal.

## Pengujian

Pemeriksaan yang bisa dijalankan di komputer tanpa Rust:

```bash
node --check web/app.js
node --test tests/*.test.mjs
```

Di GitHub Actions build Rust dilakukan otomatis. Untuk uji alur saat sudah tersedia Worker lokal terkonfigurasi:

```bash
BASE_URL=http://127.0.0.1:8787 node tests/smoke.mjs
```

Script smoke membuat **satu booking simulasi**: gunakan database lokal, jangan produksi tanpa persetujuan.

## Status & catatan kejujuran

- Migrasi fitur/kontrak ke source Rust, frontend, SQL D1, OpenAPI, dan workflow GitHub Actions sudah disiapkan.
- JavaScript/kontrak dasar/SQL telah diperiksa secara statis. **Source Rust belum berhasil dikompilasi di lingkungan penyusunan ini** (toolchain Rust dan akses jaringan tidak tersedia). Build Cloudflare, uji runtime, dan integrasi live masih wajib dilaksanakan sebelum menyatakan JogjaTrans final.
- Belum ada repository JogjaTrans baru atau Worker publik yang dibuat melalui sesi ini. Itu akan membutuhkan akses akun yang sesuai.
- Jangan mengubah database/Worker/repo JogjaStay.
