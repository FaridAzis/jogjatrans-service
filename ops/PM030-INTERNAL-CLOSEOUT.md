# PM030 — Finalisasi internal staging

## Canonical booking event

JogjaTrip [run 47105451262](https://github.com/Sapexxx/jogjatrip-itinerary/actions/runs/47105451262), [artifact 15717573835](https://github.com/Sapexxx/jogjatrip-itinerary/actions/runs/47105451262/artifacts/15717573835). Zip SHA-256 `41953afec65e871191e678085ee19294a8fa09a5bbb06b922b3b62f787dea2f5` diverifikasi. Provider 3/3 dan pemeriksaan 24/24, kegagalan nol, `PASS_EVENT_AUTH_CANONICAL_GET`. Bukti ini merekam akses GET-only staging dalam jendela yang disetujui.

[Evidensi penutupan](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47094956393) diperlukan sebelum transaksi. E1 memerlukan hasil `PASS_CANONICAL_WINDOW_AND_CLOSURE`, tiga provider pulih, dan bukti dedicated reader `PASS_EVENT_READER_DENIED_AFTER_EXPIRY`. Sesudah approval, E1 memverifikasi versi tertutup, journal 100/33/57, serta enam posisi cursor inbox terhadap [baseline 15712361506](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47092623085/artifacts/15712361506), sebelum mutasi pertama.

## Stay E1 dan Wisata E1

Driver menjalankan dua kasus berurutan di paket kandidat 15628619813 dengan server dan database asli pada loopback. Stay memakai H08/R0801, dua model rental yang disetujui dan dua tanggal Wisata #66. Wisata memakai dua kamar dan dua model rental di sekitar tanggal yang diaudit. Keduanya menguji single simulated payment, volume empat add-on, voucher, replay, refund rental 90%, dan stok pulih. Referensi hasil tersedia di `evidence/pm030-native-e1-disposable-2026-12-03.json`.

Workflow `pm030-e1-window.yml` memakai environment terlindungi yang sama dengan canonical. Ia membuka flag transaksi minimum, menjalankan Stay dan Wisata secara berurutan, lalu mengembalikan versi tertutup. Canonical, scheduler, Worker-origin checkout Trans dan sync tetap OFF sepanjang E1. Bukti disposable tidak menaikkan hitungan 13/18 staging.

## Catalog, independence, dan monitoring

Baseline staging menunjukkan outbox Stay dan Trans tidak memiliki sampel, sehingga empat arah berstatus `NO_SOURCE_SAMPLE`. Enam event Wisata tidak memiliki receipt yang cocok di inbox Stay dan Trans. Ini bukti receipt belum teramati sewaktu sync staging OFF dan belum membuktikan kegagalan autentikasi atau retry. Uji staging berikutnya memerlukan satu event sintetis yang ditandai per sumber, pembuktian kedua recipient, dan verifikasi cursor serta lag dalam jendela terpisah. Pengujian disposable 6/6 dipertahankan sebagai bukti pendukung.

Independence formal PR-16 dan observasi 24 jam memerlukan intervensi staging dan otorisasi tersendiri. Baseline enam arah bukan observasi berkelanjutan. Production dan I6 NO-GO.

## Handoff setelah canonical closure

[Run penutupan 47123794788](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47123794788) dan [artefak 15730328169](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47123794788/artifacts/15730328169) membuktikan restore 3/3, reader HTTP 401 3/3, dan jurnal 100/33/57. Gate E1 versi baru menggunakan recovery yang dipin serta memeriksa binding dari versi Worker yang aktif. Run E1 lama berhenti pada gate sebelum approval dan transaksi. Branch review tidak berisi request pemicu baru.

| Paket | Bukti saat ini | Yang diperlukan untuk staging |
| --- | --- | --- |
| E1 Stay dan Wisata | Driver native disposable PASS; gate baru diuji terhadap artefak recovery asli | Review perubahan, satu request E1 dan approval terpisah |
| E6 Stay | Native disposable PASS, satu percobaan scheduler dan stok pulih | Window staging khusus, scope fault ke satu booking sintetis dan bukti rollback |
| E6 Wisata | Native disposable PASS, dua percobaan scheduler dan stok pulih | Window khusus dan otorisasi scheduler; jalur cron opsional menolak antrean recovery lain |
| E6 Trans | Bukti sebelumnya mencakup dua peer, dua percobaan dan refund rental 90% | Fault injection yang dibatasi ke satu hold di staging, dengan rollback yang terotorisasi |
| Catalog HTTPS | Checker memerlukan ID, sequence, resource sintetis, dan waktu yang cocok pada enam arah; verifikator menggabungkan replay dan receipt inbox | Satu event sintetis per sumber, enam kredensial reader yang disetujui, sinkronisasi dan replay dalam window terpisah |
| Worker-origin | Proyeksi read-only merekam cursor inbox, status scheduler dan waktu percobaan; verifikator mengharuskan ledger sumber dan penerimaan nyata | Bukti sinkronisasi serta pemulihan dari staging; belum ada klaim PASS |
| PR-16 | Verifikator memastikan Trip OFF, satu provider OFF, dan Monitor OFF diuji pada jendela masing-masing dengan booking berbeda | Approval isolasi, eksekusi dan pemulihan staging |
| Observasi 24 jam | Runner internal 6 arah mengambil sampel per menit pada host yang dapat hidup 24 jam; reporter memerlukan ledger independen | Konfigurasi stabil, jendela disetujui, dan sumber penerimaan Trip untuk 12 arah |

Perintah operasi berikut hanya untuk operator dengan otorisasi masing-masing.

- HTTPS katalog: `node ops/pm030-catalog-event-readonly.mjs --live approved-fixtures.json`. Jalankan observer `--catalog-fixtures` sebelum dan setelah replay terotorisasi; satukan dua sampel dan hasil HTTPS dengan `pm030-catalog-staging-evidence.mjs`.
- Monitoring internal: `node ops/pm030-monitor-24h.mjs approved-window.json new-evidence-directory expected.ndjson`. Jalankan pada awal jendela di host yang dapat menyelesaikan 24 jam. Runner menyimpan probe dan telemetri; hasil selama jendela belum merupakan coverage 24 jam.
- Worker-origin: `node ops/pm030-worker-origin-evidence.mjs probes.ndjson sync-telemetry.ndjson pinned-event-ledger.json`. Status scheduler harus cocok dengan receipt dan arah yang diamati. Kegagalan dan pemulihan diverifikasi saat ledger mewajibkannya.
- PR-16: `node ops/pm030-formal-independence-evidence.mjs collected-staging-evidence.json`. Ini gate jenis bukti, bukan pengganti uji formal dan approval isolasi.

Tidak ada token asli dalam artefak. Production dan I6 tetap NO-GO.
