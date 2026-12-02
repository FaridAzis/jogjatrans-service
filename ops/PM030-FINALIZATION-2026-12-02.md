# Finalisasi interoperabilitas PM030 · 2 Desember 2026

## Arsitektur dan kontrak

JogjaStay (Workers + D1) memiliki reservasi kamar. JogjaTrans (Rust Worker + D1) memiliki rental. JogjaWisata (Flask di Vercel + Turso) memiliki tiket dan kuota per tanggal. Aplikasi yang menerima pesanan menjadi Service Requester untuk pembayaran dan jurnal asal. Setiap provider memiliki persediaan, jurnal idempotensi dan bukti konfirmasi sendiri. JogjaTrip adalah Service Requester tambahan. Ketiga aplikasi memiliki jalur pemesanan mandiri.

```mermaid
flowchart TB
  O["Aplikasi asal / Service Requester"] --> H["Stay · kamar"]
  O --> T["Trans · kendaraan"]
  O --> W["Wisata · tiket"]
  H --> E["Feed booking dan katalog"]
  T --> E
  W --> E
  E --> I["Inbox dan cursor per aplikasi"]
```

| Aplikasi | API contract 0.2.0 dan 0.3.0 | Panduan integrasi | Kandidat QA |
|---|---|---|---|
| Stay | [Kontrak](https://github.com/FaridAzis/jogjastay-hotel-service/blob/79f076eb8ef98fd9a31c0c4f9f02fea33084ca4a/interop-contract.yaml) | [Integrasi](https://github.com/FaridAzis/jogjastay-hotel-service/blob/79f076eb8ef98fd9a31c0c4f9f02fea33084ca4a/docs/integration-guide.md) | [PR #28](https://github.com/FaridAzis/jogjastay-hotel-service/pull/28) |
| Trans | [OpenAPI](https://github.com/FaridAzis/jogjatrans-service/blob/e355dbf9ec45bf907120939ce34061c9c99c87da/web/openapi.json) | [Integrasi](https://github.com/FaridAzis/jogjatrans-service/blob/e355dbf9ec45bf907120939ce34061c9c99c87da/docs/integration-guide.md) | [PR #27](https://github.com/FaridAzis/jogjatrans-service/pull/27) |
| Wisata | [Kontrak](https://github.com/FaridAzis/jogjawisata-service/blob/9ec81c61c591bb917f6dd877f43608c72070abc6/interop-contract.yaml) | [Integrasi](https://github.com/FaridAzis/jogjawisata-service/blob/9ec81c61c591bb917f6dd877f43608c72070abc6/docs/integration-guide.md) | [PR #8](https://github.com/FaridAzis/jogjawisata-service/pull/8) |

```mermaid
sequenceDiagram
  participant U as Pengguna
  participant S as Service Requester
  participant P as Provider add-on
  U->>S: Setujui harga akhir
  S->>P: HOLD semua pilihan
  alt Semua HOLD sukses dan harga cocok
    S->>S: Catat satu pembayaran simulasi
    S->>P: CONFIRM per baris
    alt Konfirmasi belum pasti
      S->>P: GET status hold saat rekonsiliasi
      P-->>S: Status, bukti bayar, voucher
    end
    S-->>U: Status pesanan dan bukti
  else HOLD gagal atau harga berubah
    S->>P: RELEASE hold yang berhasil
    S-->>U: Minta tinjau ulang, tanpa pembayaran
  end
```

## Penggunaan dan aturan transaksi

- **Stay.** Pilih hotel, tipe kamar dan tanggal check-in/check-out. Pilih add-on jika tersedia, setujui ringkasan lalu lihat bukti di Cek Booking.
- **Trans.** Pilih motor/mobil dan tanggal sewa. Bayar rental mandiri saat pengambilan. Pembatalan sebelum pembayaran gratis. Checkout dengan add-on memakai satu pembayaran simulasi di awal. Rental yang sudah dibayar dan memenuhi syarat mendapat 90% refund. Lihat rincian, invoice dan voucher di Cek Booking.
- **Wisata.** Pilih destinasi, tanggal kunjungan dan kuantitas tiket. Tambahkan penginapan atau kendaraan bila dibutuhkan. Tinjau harga akhir, selesaikan pembayaran simulasi dan ambil e-ticket dari pesanan.
- Maksimal tiga baris per jenis add-on. Setiap selisih harga memerlukan persetujuan baru. Penyedia menerima 100% alokasi komponen tanpa diskon, biaya layanan atau komisi. Refund tiap komponen mengikuti kebijakan providernya.
- Untuk status konfirmasi tidak pasti, gunakan Cek Booking dan rekonsiliasi operasional. Rekonsiliasi membaca bukti dari provider memakai correlation ID STY, TRN, WIS atau TRP dan nomor baris. Scheduler tidak mengirim HOLD, CONFIRM atau pembayaran ulang.

## Bukti dan cakupan

| Aplikasi | Bukti API staging dari matriks | Bukti tambahan pada fixture disposable |
|---|---|---|
| Stay | E2–E5 PASS, E6 parsial, E1 terbuka | E1 dengan dua kendaraan dan dua tiket, total serta empat voucher, bukti satu pembayaran, stok dan replay. E6 outage peer memaksa percobaan pertama tetap pending, lalu GET terjadwal menyelesaikan konfirmasi dengan referensi yang sama. |
| Trans | E1–E5 PASS, E6 terbuka | E6 Worker terkompilasi + Wisata aktual di loopback. Dua tick scheduler, satu CONFIRM, satu pembayaran, pembatalan idempoten, refund rental 90%, stok kendaraan dan tiket kembali. |
| Wisata | E2–E5 PASS, E6 parsial, E1 terbuka | E1 dengan dua kamar dan dua kendaraan, total serta empat voucher, bukti satu pembayaran, stok dan replay. E6 fixture kehilangan respons setelah commit, peer outage, dua percobaan scheduler dan replay tanpa POST baru. |

[Matriks resmi E1–E6](./PM030-REAL-ACCEPTANCE-MATRIX.md) memuat 13 PASS API, 2 parsial dan 3 belum diuji di staging dalam 18 kasus provider. Acceptance bersama 0/24. Jalur E1/E6 di [workflow disposable](../.github/workflows/pm030-disposable-acceptance.yml) memakai build Trans dari [paket yang direviu](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46810490916/artifacts/15571905114), DB temporer dengan pembatalan terbatas fixture dan tanpa kredensial deployment.

Bukti staging yang digunakan kembali adalah [deployment GET-only](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46810490916), [public inventory](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46812897308), [pembayaran dan refund E1 Trans](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46808089945), [rekonsiliasi E5 Trans](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46804099221), [pemulihan E6 Stay](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46611421153) dan [pemulihan E6 Wisata](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46636845466).

## Keamanan dan rilis

- [Handoff GET-only](./PM030-JOGJATRIP-READONLY-PREPARATION.md) mendefinisikan hash per provider, kedaluwarsa dan scope hostname/method/path. Staging hanya membuka capabilities/offers untuk kredensial ini setelah konfigurasi disetujui. Token event feed terpisah dari token booking.
- Stay CLI dan test mengunci WebSocket dev dependency ke versi patched. Audit npm lockfile menunjukkan nol advisory setelah perbaikan. Audit pip pada paket Wisata yang terinstal menemukan nol advisory. Pemeriksaan yang terfokus ini belum mencakup audit lengkap seluruh dependensi runtime Rust dan konfigurasi jaringan.
- Audit otomatis Chromium dilakukan pada viewport 1440 dan 390 dengan GET/HEAD publik. Kandidat HTML/CSS disajikan lokal di atas respons katalog staging. Enam tampilan kandidat memiliki lebar yang sesuai, tanpa page error dan tanpa pelanggaran axe untuk aturan WCAG A/AA yang dijalankan. Browser publik memblokir aset eksternal. Perbaikan kontras dan keyboard belum dideploy.
- **Rollback fase GET-only.** Cabut konfigurasi fingerprint Trip yang baru atau biarkan kedaluwarsa sesuai jendela yang disetujui. Pertahankan kredensial provider yang ada dan flag transaksi OFF. Jika konfigurasi sebagian berhasil, baca laporan per provider sebelum retry. Gunakan versi tertutup yang tercatat pada [handoff](./PM030-JOGJATRIP-HANDOFF.md).
- **Rollback fase transaksi yang kelak disetujui.** Hentikan transaksi baru setelah hasil tidak pasti. Rekonsiliasi pesanan sintetis yang tepat, periksa jurnal, payment reference dan stok. Lakukan kompensasi sesuai bukti dan kebijakan. Simpan histori dan pulihkan versi/flag tertutup setelah semua fixture terminal.
- **Checklist tersisa.** Tiga hash Trip yang disetujui, hasil authenticated GET, serta kredensial dan subfase event-feed yang terpisah. Setelah jendela transaksi disetujui, selesaikan kasus staging yang terbuka, verifikasi tiga jalur mandiri dengan Trip terisolasi dan lengkapi bukti bersama. Amati lag sinkronisasi selama 24 jam dan catat p95 aktual Vercel terhadap target dua menit. Persetujuan PM dan pemilik provider tetap dibutuhkan sebelum rilis.
