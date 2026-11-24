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
