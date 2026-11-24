# Kontrak Transport untuk tim Itinerary Yogyakarta

Backend Transport berbasis **Rust**, berbeda dari Hotel JavaScript dan Wisata Python. URL produksi: `TRANSPORT_BASE_URL=https://jogjatrans-service.jogjawisata.workers.dev`. Kontrak perjalanan TR- dipertahankan terpisah dari rental RT-.

**Kontrak tetap seperti prototipe Go (MVP):**

- `GET /health`
- `GET /api/v1/regions` → `{ "regions": ["Kota Yogyakarta", "Sleman", "Bantul", "Gunungkidul", "Kulon Progo"] }`
- `GET /api/v1/transport/options?origin=Sleman&destination=Bantul&date=2026-12-01&passengers=2`
- `GET /api/v1/transport/options/CAR`
- `POST /api/v1/transport/bookings` (header `Idempotency-Key` unik 16–100 karakter)
- `GET /api/v1/transport/bookings/{id}` (header `X-Booking-Token` privat)
- `GET /api/v1/integrations/hotels?city=Sleman` (live JogjaStay)
- `GET /api/v1/integrations/wisata?region=Sleman` (live Wisata Jogja)
- `GET /api/openapi.json`

Contoh hasil pencarian option (tarif simulasi):

```json
{"options":[{"id":"CAR","name":"Mobil Privat","capacity":4,"price":205000,"currency":"IDR","perPerson":false,"quotaAvailable":3,"available":true,"origin":"Sleman","destination":"Bantul","travelDate":"2026-12-01","passengers":2,"priceType":"SIMULATED"}],"simulation":true}
```

Di sistem berjalan, `options` berisi SHUTTLE, CAR, VAN. Nilai kuota dapat berkurang karena booking demo.

Contoh booking:

```http
POST /api/v1/transport/bookings
Content-Type: application/json
Idempotency-Key: unique-transport-booking-2026-0001

{"optionId":"CAR","origin":"Sleman","destination":"Bantul","travelDate":"2026-12-01","passengers":2,"customerName":"Pengguna Demo"}
```

Respons `201` berisi `bookingId`, `accessToken`, `status:"recorded"`, `totalPrice`, `simulation:true`. **Itinerary wajib melindungi `accessToken` dan tidak menampilkannya kepada orang lain**. Retry persis sama mengembalikan respons `200`, kunci sama dengan input berbeda mengembalikan `409`; jika kuota habis juga `409`. Tidak ada pembayaran atau booking hotel/wisata secara otomatis.

Data Hotel/Wisata live hanyalah referensi untuk membantu memilih rute administratif. Titik hotel dan wisata belum dipakai untuk estimasi jarak geografis. API health, semantic, katalog rental dan perjalanan diperiksa oleh smoke test produksi. Status pembayaran perjalanan TR- tetap `not_applicable`; rental RT- memakai `unpaid`/`paid` berdasarkan verifikasi manual staf. Lihat [CRS v0.1.1](crs-vocabulary.json). Pengujian orkestrasi transaksi gabungan dilakukan oleh tim Itinerary.

## Kontrak rental RT- untuk Saga JogjaTrip

| Operasi | Kontrak |
|---|---|
| GET /api/v1/rentals/vehicles | startDate dan endDate inklusif; 1–30 hari, type/category/withDriver, priceType SIMULATED, simulation true, currency IDR, priceUnit day, unitsAvailable, available, totalPrice. |
| POST /api/v1/rentals/bookings | JSON vehicleId, startDate, endDate, withDriver, customerName, customerPhone; paymentMethod opsional (default cash_on_pickup). Idempotency-Key unik 16–100 karakter ASCII alfanumerik, hyphen atau underscore. |
| GET /api/v1/rentals/bookings/{id} | X-Booking-Token privat dari respons POST, disimpan di backend JogjaTrip. Tidak tampilkan token provider pada browser, log atau URL. |
| Pembatalan RT- | Tidak ada endpoint cancel untuk partner. Staf JogjaTrans mengubah status melalui dashboard sesuai otorisasi dan aturan layanan. |

Harga per hari adalah estimasi simulasi; total rental = jumlah hari inklusif × (dailyPrice + driverDailyPrice bila dengan sopir). Motor dengan sopir ditolak 400. Stok dihitung menurut tanggal tumpang tindih, termasuk recorded/contacted/confirmed. Katalog bukan jaminan stok sampai POST.

Respons booking pertama 201, replay key dan payload identik 200 dengan ID/token yang sama. Konflik fingerprint pada request valid dengan key yang sama menghasilkan 409 IDEMPOTENCY_CONFLICT; stok habis 409 FULL. Token hilang/terlalu pendek menghasilkan 401; token salah atau pasangan ID/token tidak ditemukan 404. Simpan key dan ID secara aman di backend; bila POST timeout, JogjaTrip menandai UNKNOWN dan meminta rekonsiliasi, bukan membuat booking baru dengan key lain.

Status recorded/contacted = permintaan tercatat/dihubungi (PENDING di JogjaTrip), bukan kendaraan confirmed. Status confirmed hanya setelah tindakan staf; cancelled/declined mengikuti keputusan staf. PaymentState terpisah, unpaid atau paid menurut verifikasi manual staf. Tidak ada jaminan pembayaran nyata ataupun rollback atomik lintas provider.

### Pemulihan ketika Saga gagal

Jika RT- sudah tercatat dan komponen lain gagal, JogjaTrip mencatat requiresManualAction=true. Operator kelompok yang berwenang menghubungi staf JogjaTrans melalui saluran privat, dengan ID referensi yang cukup; jangan menyebarkan token atau kontak tamu. Staf memeriksa booking, lalu membatalkan jika memenuhi kebijakan. JogjaTrip melakukan GET status dengan token yang telah disimpan. Jangan melaporkan cancelled sebelum provider mengembalikannya. Untuk UNKNOWN, pemulihan dilakukan setelah bukti status tersedia. SLA operasional perlu disepakati pemilik layanan, bukan angka yang dijamin oleh aplikasi.

### Bukti dan cara uji

- Read-only: `BASE_URL=https://jogjatrans-service.jogjawisata.workers.dev node tests/crs-smoke.mjs`.
- `npm run test:contract` menjalankan tes kontrak dan SQL lokal.
- `node tests/rental-smoke.mjs` hanya boleh dijalankan terhadap Worker loopback dengan D1 lokal disposable. Membuat satu reservasi fixture, menguji replay, konflik, akses privat, status dan stok; menolak BASE_URL produksi.
- Uji lintas provider Saga, timeout dan kompensasi manual perlu lingkungan demo terisolasi, persetujuan semua pemilik dan bukti dari JogjaTrip.

## Revalidasi checkout

JogjaTrip mengambil katalog terbaru sebelum konfirmasi dan mengirim `expectedTotalPrice` (integer IDR, opsional untuk klien lama) pada POST rental. Jika berbeda dengan harga server, booking baru ditolak `409 PRICE_CHANGED` tanpa mengurangi stok. `409 FULL` berarti stok tidak tersedia; jangan lanjutkan otomatis. Tampilkan quote baru dan minta persetujuan sebelum membuat permintaan baru. Untuk timeout atau respons tidak pasti, gunakan kembali payload dan Idempotency-Key yang sama; jangan mengganti key sebelum status jelas. Replay booking yang sudah tercatat dikembalikan sebelum pemeriksaan harga baru. Pengujian lokal dan lintas aplikasi harus dicatat terpisah.
