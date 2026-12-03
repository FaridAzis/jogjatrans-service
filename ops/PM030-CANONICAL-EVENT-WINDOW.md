# PM030 · Jendela canonical booking event GET-only

Jendela usulan 3 Desember 2026 pukul 18.00–20.00 WIB menggunakan
`2026-12-03T11:00:00Z` sampai `2026-12-03T13:00:00Z`.
Nilai konfigurasi staging masing-masing provider adalah
`BOOKING_EVENT_ITINERARY_READER_START_AT=1796295600` dan
`BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT=1796302800`.
Status jendela saat checkpoint ini dicatat adalah **usulan**.
Gunakan batas baru yang disetujui kedua operator bila jendela ini terlewat.

## Bukti rotasi dan usulan pengganti

GitHub Environment `interop-staging` mencatat pembaruan tiga dedicated reader
pada 3 Desember 2026, 11.26.02–11.26.32 WIB dan tiga fingerprint terkait pada
11.26.46–11.27.17 WIB. Metadata Vercel mencatat pemasangan reader Wisata pada
11.55.44 WIB di project staging. Artifact rollout 15686614588 menunjukkan
fingerprint 3/3 cocok. Halaman pengaturan secret JogjaTrip mengembalikan 404 bagi
akun pemeriksa. Gabungan bukti ini mengonfirmasi pembaruan dan kecocokan saat
rollout. Bukti bahwa nilai lama yang terpapar telah diganti pada kedua sisi
dan dicabut belum tersedia. Status aktivasi **NO-GO**.

Usulan pengganti **4 Desember 2026 pukul 18.00–20.00 WIB**, dengan batas
`2026-12-04T11:00:00Z` sampai `2026-12-04T13:00:00Z` dan epoch
`1796382000` sampai `1796389200`. Ini belum disepakati atau diterapkan.
Setelah operator kedua sisi mengonfirmasi rotasi dan jendela, kelompokkan
aktivasi tiga provider, authenticated GET dan penutupan pada satu approval
`interop-staging` bila prosedur operator mengizinkan. Catat versi tertutup
sebelum membuka dan pastikan yang berwenang menutup tersedia hingga expiry.

## Sebelum pembukaan

1. Konfirmasi kedua operator menyetujui jendela dan kedua sisi telah menggunakan
   tiga dedicated reader yang sama. Pastikan token aktif merupakan pengganti
   setelah paparan sebelumnya. Bila riwayatnya belum dapat dibuktikan, rotasikan
   tiga reader lewat secret store resmi dan bandingkan fingerprint secara
   independen sebelum aktivasi. Pertahankan `BOOKING_EVENT_FEED_KEYS`.
2. Periksa versi aktif, binding staging, scheduler, flag transaksi serta status
   workflow dan pastikan tidak ada transaksi atau perubahan konfigurasi lain.
   Simpan bukti baseline jurnal 100 Stay, 33 Trans, 57 Wisata.
3. Siapkan pembukaan dan penutupan secara berpasangan. Gunakan environment
   terlindungi `interop-staging` dan persetujuan operator. Ubah hanya
   `BOOKING_EVENT_CANONICAL_ENABLED` dan dua batas dedicated reader. Jangan
   gunakan jalur aktivasi sync yang juga mengubah scheduler. Selama jendela,
   booking-event sync, catalog-event sync, scheduler dan flag transaksi OFF.
4. Setelah aktivasi nyata dan terverifikasi pada tiga provider, buat catatan
   otorisasi yang memicu workflow `pm030-trip-event-live.yml`. Artifact
   `pm030-authenticated-event-get-redacted` mencakup autentikasi, scope,
   schema, replay, cursor dan jumlah canonical per provider. Checker GET tidak
   menyimpan body event.

## Penutupan dan pemulihan

Tutup saat jendela berakhir atau segera jika pemeriksaan gagal. Pastikan
`BOOKING_EVENT_CANONICAL_ENABLED=false` di ketiga provider. Expiry hanya
membatasi dedicated reader. Verifikasi juga bahwa scheduler dan flag transaksi
tetap OFF. Bila rollback diperlukan, periksa kembali identitas versi tertutup
terhadap bukti run 47038256490 sebelum mengembalikannya.

| Provider | Versi staging tertutup pada rollout 47038256490 |
| --- | --- |
| Stay | `8da98aa2-938a-44b4-a69f-c975a4906074` |
| Trans | `050cd542-3eaf-46f8-ae54-5bd4fc4a0456` |
| Wisata | `dpl_64YKbrhqUn6xnqR9HTx9pv6qhxMe` |

Khusus Wisata, pulihkan alias staging dan pengaturan proyek agar deployment
berikutnya juga tertutup. Setelah expiry, jalankan
`node ops/pm030-trip-event-check.mjs --closed` di konteks operator terlindungi,
dengan batas UTC dan kredensial dari environment resmi. Hasil 401 untuk dedicated
reader harus dilengkapi dengan bukti konfigurasi flag OFF, health, reader map
tetap utuh, dan hitungan jurnal melalui SELECT read-only. Pertahankan cursor dan
seluruh data historis.

Acceptance transaksi internal memerlukan approval tersendiri setelah penutupan
terbukti. Audit fixture 47046343524 dapat dipakai untuk pemilihan slot, dengan
preflight ulang tepat sebelum transaksi untuk mengetahui konflik terbaru.
