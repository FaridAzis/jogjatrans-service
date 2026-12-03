# PM030 — Finalisasi internal staging

## Canonical booking event

JogjaTrip [run 47105451262](https://github.com/Sapexxx/jogjatrip-itinerary/actions/runs/47105451262), [artifact 15717573835](https://github.com/Sapexxx/jogjatrip-itinerary/actions/runs/47105451262/artifacts/15717573835). Zip SHA-256 `41953afec65e871191e678085ee19294a8fa09a5bbb06b922b3b62f787dea2f5` diverifikasi. Provider 3/3 dan pemeriksaan 24/24, kegagalan nol, `PASS_EVENT_AUTH_CANONICAL_GET`. Bukti ini merekam akses GET-only staging dalam jendela yang disetujui.

Run canonical awal 47094956393 gagal pada verifikasi penutupan. Dasar gate E1 sekarang adalah [run pemulihan 47123794788](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47123794788) dan [artefak 15730328169](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47123794788/artifacts/15730328169). Gate memverifikasi tiga versi tertutup, health, journal 100/33/57 beserta upper cursor, dan 9 penolakan HTTP 401 setelah expiry sebelum meminta review environment. Setelah approval, runner mengulang validasi bukti, membaca binding versi Worker yang benar-benar aktif, dan membandingkan enam cursor inbox dengan [baseline 15712361506](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47092623085/artifacts/15712361506) sebelum mutasi pertama.

## Stay E1 dan Wisata E1

Driver menjalankan dua kasus berurutan di paket kandidat 15628619813 dengan server dan database asli pada loopback. Stay memakai H08/R0801, dua model rental yang disetujui dan dua tanggal Wisata #66. Wisata memakai dua kamar dan dua model rental di sekitar tanggal yang diaudit. Keduanya menguji single simulated payment, volume empat add-on, voucher, replay, refund rental 90%, dan stok pulih. Referensi hasil tersedia di `evidence/pm030-native-e1-disposable-2026-12-03.json`.

Workflow `pm030-e1-window.yml` memakai environment terlindungi yang sama dengan canonical. Ia membuka flag transaksi minimum, menjalankan Stay dan Wisata secara berurutan, lalu mengembalikan versi tertutup. Canonical, scheduler, Worker-origin checkout Trans dan sync tetap OFF sepanjang E1. Bukti disposable tidak menaikkan hitungan 13/18 staging.

## Antrean GitHub Actions E1 — 4 Desember 2026 WIB

[Run 47146603530](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47146603530) attempt 2 mempertahankan evidence gate SUCCESS. Job `144469344346` QUEUED tanpa log runner; akun FaridAzis menerima notifikasi review, tetapi tidak melihat tombol Review deployments dan API `pending_deployments` mengembalikan `[]` pada kedua attempt. `interop-staging` mewajibkan review FaridAzis, dengan Prevent self-review dan wait timer OFF. Run recovery sebelumnya berhasil pada environment yang sama. GitHub menunjukkan rerun [47146193656](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47146193656) menunggu run terbaru dalam grup `interop-02-staging`; pembatalannya tidak melepaskan job terbaru. Penyebab server belum terkonfirmasi. Bukti tersebut siap disertakan ke GitHub Support. Jangan ulangi run tanpa pemulihan approval atau perubahan material yang ditinjau.

## E6 pada kandidat staging saat ini

| Provider | Bukti tersedia | Kebutuhan untuk eksekusi staging |
| --- | --- | --- |
| Stay | Controlled response loss staging pada kandidat lama dan scheduled recovery pada paket disposable kandidat saat ini | Workflow lama masih mengunci versi periode 1 Desember dan deployment Wisata dengan cancellation ON. Adaptasikan ke tiga baseline tertutup yang diverifikasi di atas dan gunakan fixture serta fault hook yang terikat pada satu booking. |
| Trans | [Disposable dua peer](evidence/pm030-trans-e6-two-peers-disposable-2026-12-03.json) mencatat dua upaya recovery, satu pembayaran dan refund rental 90% | Jalankan fault hanya pada hold sintetis yang dimiliki runner, buktikan recovery scheduler dan cleanup tanpa menghentikan peer untuk pengguna lain. |
| Wisata | Disposable paket 15628619813 membuktikan scheduled recovery dua kali dan pemulihan stok | Jalankan pada alias staging terisolasi dengan fault terikat pada satu booking dan verifikasi rollback terpisah dari perubahan alias maupun variabel proyek. |

Harness loopback `pm030-stay-e6-native-local.mjs` dan `pm030-wisata-e6-native-local.mjs` serta bukti [Stay](evidence/pm030-stay-e6-disposable-2026-12-03.json) dan [Wisata](evidence/pm030-wisata-e6-disposable-2026-12-03.json) memakai paket kandidat yang sudah direview. Mode recovery Stay bersifat opsional dan job staging E1 tidak memilihnya.

E6 memerlukan paket terlindungi tersendiri setelah E1 memulihkan baseline. Ketiga bukti disposable tetap dipakai tanpa menghitungnya sebagai PASS staging.

## Catalog, independence, dan monitoring

Baseline staging menunjukkan outbox Stay dan Trans tidak memiliki sampel, sehingga empat arah berstatus `NO_SOURCE_SAMPLE`. Enam event Wisata tidak memiliki receipt yang cocok di inbox Stay dan Trans. Ini bukti receipt belum teramati sewaktu sync staging OFF dan belum membuktikan kegagalan autentikasi atau retry. Uji staging berikutnya memerlukan satu event sintetis yang ditandai per sumber, pembuktian kedua recipient, dan verifikasi cursor serta lag dalam jendela terpisah. Pengujian disposable 6/6 dipertahankan sebagai bukti pendukung. Gunakan `pm030-catalog-event-readonly.mjs --live <manifest.json>` untuk bukti autentikasi enam identitas peer, schema, pagination, dan replay dalam jendela GET yang disetujui. Gunakan `pm030-sync-inbox-observer.mjs --catalog-fixtures <evidence.json> <manifest.json>` sebelum dan sesudah replay, lalu `pm030-catalog-staging-evidence.mjs` untuk mencocokkan outbox dan inbox, mendeteksi receipt hilang atau tak terduga, dan merekam p95. Jaga kode arah `CATALOG_READ_<SUMBER>_TO_<PENERIMA>` di secret store. Bukti HTTPS dan receipt database keduanya diperlukan sebelum menyatakan enam arah PASS.

Independence formal PR-16 dan observasi 24 jam memerlukan intervensi staging dan otorisasi tersendiri. Baseline enam arah bukan observasi berkelanjutan. Production dan I6 NO-GO.
