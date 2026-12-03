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
