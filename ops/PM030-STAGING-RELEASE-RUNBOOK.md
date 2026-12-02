# PM030 · paket eksekusi akhir staging

Status awal paket ini: 13 dari 18 kasus API provider PASS, dua parsial, tiga belum diuji. Acceptance bersama empat aplikasi 0/24. [Workflow disposable E1/E6](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46816599784) PASS. [Matriks dan profil bukti](./PM030-REAL-ACCEPTANCE-MATRIX.md) tetap menjadi sumber status acceptance.

## 1. JogjaTrip GET-only

1. Run lama [46817123940](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46817123940) dibatalkan. Run pengganti [46817921561](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46817921561) perlu tiga Environment secrets di `interop-staging` dan approval pemilik. Attempt pertama berhenti sebelum deployment ketika validasi tiga fingerprint gagal. Attempt 2 dipicu setelah pemilik menyimpan ulang ketiga secrets dan berada di approval `interop-staging` pada pemeriksaan terakhir.
2. Run konfigurasi hanya memakai paket yang direviu di [46810490916](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46810490916). Tunggu hasil konfigurasi sukses dan periksa tiga versi, waktu kedaluwarsa 24 jam, status flag, dan jumlah baris D1 sebelum/sesudah. Wisata memverifikasi project dan storage staging serta flags melalui control plane. Verifikasi jumlah baris independen Wisata membutuhkan akses baca Turso staging.
3. Setelah konfigurasi PASS, minta tim JogjaTrip menjalankan [authenticated read-only workflow](https://github.com/Sapexxx/jogjatrip-itinerary/actions/workflows/phase3-provider-readonly.yml) di main. Terima bukti capabilities dan offers dari tiga provider serta hasil readiness transaksi terpisah. Simpan run ID dan hasil ringkas tanpa token, fingerprint, atau nilai offer ID sensitif. [Handoff provider](./PM030-JOGJATRIP-HANDOFF.md)

## 2. Kandidat staging

| Provider | Kandidat dengan CI PASS | Versi tertutup sebelum konfigurasi Trip |
|---|---|---|
| Stay | `79f076eb8ef98fd9a31c0c4f9f02fea33084ca4a` · 4/4 | `6c9b5045-6811-4f3b-a923-c6eb58beb65a` |
| Trans | `3f27621ffe6bd172b4e9f2b2045c0053fda9d2f0` · 2/2 | `74e15d2c-d9e4-46cc-a58f-2f6ec539f611` |
| Wisata | `ec5e08df8367fc485ec2e241198b14832986c7de` · 4/4 | `dpl_4hSvjQ4WKFKewJnWeCnfHYE1UJWy` |

- [Workflow paket kandidat](../.github/workflows/pm030-release-candidate-package.yml) mengumpulkan runtime dan aset dari SHA di atas, memeriksa kesepuluh run CI, menggunakan kembali artefak Wisata, membangun Worker Trans, dan mengaudit lockfile hasil build. Job ini hanya mengunggah paket checksummed dan laporan RustSec. [Build 46819128613](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46819128613) PASS dan menghasilkan [artefak kandidat 15574447424](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46819128613/artifacts/15574447424). Artefak diunduh ulang dan seluruh SHA-256 serta ZIP Wisata terverifikasi. [Artefak RustSec 15575731304](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46819128613/artifacts/15575731304) mencatat nol vulnerability dan satu peringatan dependensi transitif `worker 0.8.7 → chrono 0.4.45` yang tidak dipelihara. RustSec belum menyediakan versi chrono yang menutup advisory. Pertimbangkan penghapusan dependensi saat upstream Worker menyediakan jalur migrasi. [RUSTSEC-2026-0543](https://rustsec.org/advisories/RUSTSEC-2026-0543.html)
- Mulai rollout setelah konfigurasi serta tes GET JogjaTrip dilaporkan, dan setelah temuan audit ditinjau. Gunakan satu jendela `interop-02-staging`, satu approval `interop-staging`, dan paket yang lolos checksum. Verifikasi nama, ID, domain Cloudflare/Vercel, D1 dan Turso terhadap scope staging. Cocokkan opsi rollout dengan [preflight tertutup yang direviu](./pm030-trip-readonly-configure.mjs). Simpan versi aktif dan nama binding/secret sebelum rollout. Jika fingerprint sudah aktif, pertahankan fingerprint dan epoch kedaluwarsa yang sudah ada serta verifikasi keduanya sama tanpa mencatat nilai fingerprint.
- Verifikasi konfigurasi seluruh flag transaksi, event, sync, webhook, dan cron tetap tertutup. Gunakan database dan binding yang sama, tanpa migrasi atau reset. Verifikasi delta count staging dan kesehatan storage. Setelah rollout, jalankan `node ops/pm030-staging-network-check.mjs --require-candidate-headers`, ambil screenshot desktop dan mobile dari URL staging aktual, dan ulangi cek GET autentikasi jika token masih berlaku.
- Rollback ke versi aktif yang dicatat sebelum rollout bila health, database, UI, header, binding, atau GET gagal. Jika fingerprint aktif saat mengambil baseline, rollback juga harus mempertahankan fingerprint dan expiry yang sama. Versi pra-konfigurasi dalam tabel dipakai sebagai rujukan, sedangkan versi yang aktif tepat sebelum rollout menjadi sasaran rollback utama. Rekonsiliasi dan catat setiap provider yang sudah berubah sebelum menentukan langkah pemulihan. Pertahankan data dan histori.

### Baseline ingress GET sebelum rollout

Probe pada 2 Desember 2026 menyatakan homepage dan health HTTP 200 serta capabilities anonim HTTP 401 pada ketiga host staging. Endpoint readiness Wisata HTTP 200 dengan durable storage siap. Origin uji di luar allowlist tidak menerima CORS ber-kredensial. Pada respons homepage, Stay memiliki ketiga header yang diperiksa. Trans dan Wisata belum mengirimnya pada deployment lama. Control plane Vercel mengonfirmasi alias Wisata masih READY di `dpl_4hSvjQ4WKFKewJnWeCnfHYE1UJWy`, target staging-only, sembilan flag yang diperiksa OFF, dan dua binding fingerprint/expiry belum tersedia. Ulangi pemeriksaan setelah rollout kandidat dengan `--require-candidate-headers`.

## 3. Batch transaksi staging setelah approval terpisah

Gunakan kredensial khusus staging di environment yang dilindungi. Baseline setiap kasus meliputi stok unit per hari, ledger transaksi dan allocation, versi, flag, dan correlation ID sintetis. Kandidat fixture awal adalah H08/R0801, R0802, `HONDA_BEAT`, `SCOOPY`, serta destinasi 66. Cek kembali ketersediaan dan pilih tanggal/kuota terpisah untuk tiap kasus. Jalankan serial bila kasus memakai stok atau flag yang sama.

| Kasus | Dasar runner | Bukti wajib staging |
|---|---|---|
| E1 Stay | Checkout Stay disposable dan orkestrasi [Trans E1](./pm030-trans-e1-window.mjs) | 4 voucher dan satu order pembayaran, allocation Stay/Trans/Wisata, idempotensi, stok kembali. Port langkah E1 untuk Stay dan cocokkan binding pada kandidat. |
| E1 Wisata | Checkout Wisata disposable dan orkestrasi [Trans E1](./pm030-trans-e1-window.mjs) | 4 voucher, sekali bayar, nominal dan allocation per penyedia, kuota kembali. Port langkah E1 untuk Wisata dan cocokkan binding pada kandidat. |
| E6 Trans | [Runner disposable Trans](./pm030-trans-e6-local.mjs) | Outage pada fixture yang diotorisasi, rekonsiliasi GET terjadwal, referensi pembayaran tetap, satu konfirmasi, satu refund 90%, stok dan kuota kembali. Port kontrol gangguan dan scheduler dari loopback ke staging terisolasi. |
| E6 Stay | [Runner window Stay](./pm030-stay-e6-window.mjs) | Adaptasi versi/fixture yang dipin, outage dua tick, GET rekonsiliasi tanpa konfirmasi kedua, restore stok dan settlement. |
| E6 Wisata | [Runner window Wisata](./pm030-wisata-e46-window.mjs) | Port khusus cabang E6 dan jalankan hanya subkasus tersisa. Ambil dua tick rekonsiliasi, voucher, allocation dan bukti restore kuota. |

Verifikasi runner yang diadaptasi pada paket pinned dan periksa diff flags sebelum menjadwalkan transaksi. Setiap kasus memakai correlation ID baru dan idempotency key konsisten per operasi. Untuk respons tak pasti, verifikasi di provider sebelum replay. Saat cleanup, batalkan hanya reservasi milik fixture, verifikasi bukti pembatalan/refund dan jumlah stok awal, lalu pulihkan flag. Jika cleanup gagal, hentikan batch, jangan membuat booking baru, dan lanjutkan rekonsiliasi dari journal. Pertahankan bukti 13 kasus yang lulus, kecuali perubahan kode menyentuh jalurnya.

## 4. Acceptance bersama dan observasi

- Siapkan identitas event feed per pasangan origin–receiver dengan kredensial staging terpisah dari GET-only JogjaTrip, tanpa aktivasi selama fase read-only. Hargai batas scope tenant, endpoint feed saja, checkpoint cursor, revokasi, dan audit log. [Desain handoff](./PM030-JOGJATRIP-READONLY-PREPARATION.md)
- Matriks bersama berjalan setelah transaksi diotorisasi. E1–E6 dilakukan dari empat origin memakai fixture baru. Jalankan pula satu lifecycle end-to-end per provider dengan callback dan dependensi JogjaTrip dinonaktifkan di lingkungan staging yang disetujui.
- Observasi sinkronisasi selama 24 jam setelah event feed diotorisasi. Catat waktu commit authoritative dan waktu pertama receiver melihat event. Jalankan probe per arah setiap 30–60 detik. Catat arah, waktu, keberhasilan, ID event opak dan commit timestamp tanpa PII. Sertakan satu gangguan komunikasi yang dibatasi fixture, buktikan cursor mengejar kembali tanpa event ganda, dan simpan event yang dikirim tetapi belum terlihat.
- Panggil `node ops/pm030-sync-lag-report.mjs <probes.ndjson> <start-UTC> <end-UTC>`. Setiap baris berbentuk `{"from":"STY","to":"TRN","observedAt":"<UTC>","ok":true,"events":[{"id":"<opaque-id>","committedAt":"<UTC>"}]}`. Laporan de-duplicate event per arah dan menghitung p95 dengan nearest rank. Interval harus sudah lewat 24 jam. Semua 12 arah memerlukan sampel lag dan gap observasi maksimum lima menit. Periksa failed probes, expected-but-missing events dan pemulihan secara terpisah, karena p95 hanya dari event yang diterima.

## 5. Keputusan rilis

Production **NO-GO** sampai konfigurasi dan GET lolos, staging kandidat diverifikasi, matriks formal serta jalur mandiri PASS, observasi 24 jam selesai, audit selesai, dan PM serta pemilik layanan menyetujui. Usulkan deployment tertutup terlebih dulu, periksa health dan security headers tiap provider, buka event feed secara bertahap, lalu aktifkan transaksi satu jalur per gelombang dengan penghentian bila stock/ledger/cursor tidak cocok. Sertakan approval dan baseline rollback setiap gelombang. [Panduan penggunaan dan kontrak API](./PM030-FINALIZATION-2026-12-02.md)
