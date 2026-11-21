# JogjaTrans Rental — Pembaruan fitur

Backend **Rust / Cloudflare Workers**, penyimpanan **Cloudflare D1** yang sama dengan JogjaTrans (tetap terpisah dari database Hotel). Fitur transport antarkabupaten dan endpoint integrasi Hotel/Wisata lama tetap ada.

## Fitur

- Rental motor: Honda Scoopy (matic), Yamaha NMAX (maxi), lepas kunci.
- Rental mobil: Honda Brio (city car), Toyota Avanza (MPV), Toyota Hiace (van), lepas kunci atau dengan sopir.
- Harga per hari, pilihan tanggal mulai/akhir inklusif, maksimal 30 hari, batas pemesanan 180 hari.
- Pemeriksaan stok berdasarkan tabrakan tanggal; penulisan booking SQL atomik.
- Idempotency-Key untuk mencegah duplikasi saat retry.
- Kode reservasi `RT-*` dan token privat, berbeda dari reservasi perjalanan `TR-*`.
- Frontend utama untuk rental + menu transport antarkabupaten terdahulu.

## API

```
GET  /api/v1/rentals/vehicles?type=motor&category=all&startDate=2026-12-01&endDate=2026-12-03&withDriver=false
GET  /api/v1/rentals/vehicles/{id}
POST /api/v1/rentals/bookings
GET  /api/v1/rentals/bookings/{bookingId} (header X-Booking-Token)
```

POST rental booking menggunakan header `Idempotency-Key` (16–100 karakter) dan JSON:

```json
{"vehicleId":"AVANZA","startDate":"2026-12-01","endDate":"2026-12-03","withDriver":false,"customerName":"Pengunjung","customerPhone":"081234567890"}
```

Respons POST `201` berisi `bookingId`, `accessToken`, dan `totalPrice`. Kode akses hanya ditampilkan kepada pemesan saat reservasi berhasil; jangan disebarkan. Endpoint GET booking tidak mengembalikan nomor kontak.

Katalog dan stok adalah data contoh yang disimpan dalam kode Rust. Tidak ada pembayaran otomatis, pengiriman notifikasi, verifikasi identitas, maupun penyedia kendaraan nyata di balik katalog. Untuk penggunaan produksi publik, lengkapi persetujuan pemilik armada, manajemen inventaris admin, kebijakan privasi dan retensi nomor kontak, pembayaran, otentikasi staf, serta uji keamanan tambahan.

## Menjalankan di VS Code

1. Jalankan installer `python3 ~/Downloads/apply_jogjatrans_rental.py` di terminal folder repository yang bersih.
2. Uji `npm run test:frontend && npm run test:contract && python3 tests/rental-sql.test.py` (setelah instalasi dependency bila diperlukan).
3. Tinjau file di VS Code. `git add . && git commit -m "feat: rental motor mobil harian" && git push origin main`.
4. GitHub Actions menguji Rust/JS/SQL, menerapkan schema D1 secara idempotent, lalu deploy Cloudflare Worker.
5. Buka situs setelah workflow sukses dan lakukan cek katalog, booking, lookup. Smoke test membuat booking baru; jangan jalankan pada produksi tanpa sengaja.

`db/schema.sql` hanya menambah tabel `rental_bookings`, tidak menghapus tabel `bookings` terdahulu.
