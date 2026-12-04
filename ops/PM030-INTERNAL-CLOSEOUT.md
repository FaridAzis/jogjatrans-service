# PM030 — Finalisasi internal staging

## Canonical booking event

JogjaTrip [run 47105451262](https://github.com/Sapexxx/jogjatrip-itinerary/actions/runs/47105451262), [artifact 15717573835](https://github.com/Sapexxx/jogjatrip-itinerary/actions/runs/47105451262/artifacts/15717573835). Zip SHA-256 `41953afec65e871191e678085ee19294a8fa09a5bbb06b922b3b62f787dea2f5` diverifikasi. Provider 3/3 dan pemeriksaan 24/24, kegagalan nol, `PASS_EVENT_AUTH_CANONICAL_GET`. Bukti ini merekam akses GET-only staging dalam jendela yang disetujui.

Run canonical awal 47094956393 gagal pada verifikasi penutupan. Dasar gate E1 sekarang adalah [run pemulihan 47123794788](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47123794788) dan [artefak 15730328169](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47123794788/artifacts/15730328169). Gate memverifikasi tiga versi tertutup, health, journal 100/33/57 beserta upper cursor, dan 9 penolakan HTTP 401 setelah expiry sebelum meminta review environment. Setelah approval, runner mengulang validasi bukti, membaca binding versi Worker yang benar-benar aktif, dan membandingkan enam cursor inbox dengan [baseline 15712361506](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47092623085/artifacts/15712361506) sebelum mutasi pertama.

## Stay E1 dan Wisata E1

Driver menjalankan dua kasus berurutan di paket kandidat 15628619813 dengan server dan database asli pada loopback. Stay memakai H08/R0801, dua model rental yang disetujui dan dua tanggal Wisata #66. Wisata memakai dua kamar dan dua model rental di sekitar tanggal yang diaudit. Keduanya menguji single simulated payment, volume empat add-on, voucher, replay, refund rental 90%, dan stok pulih. Referensi hasil tersedia di `evidence/pm030-native-e1-disposable-2026-12-03.json`.

Workflow `pm030-e1-window.yml` memakai environment terlindungi yang sama dengan canonical. Ia membuka flag transaksi minimum, menjalankan Stay dan Wisata secara berurutan, lalu mengembalikan versi tertutup. Canonical, scheduler, Worker-origin checkout Trans dan sync tetap OFF sepanjang E1. Bukti disposable tidak menaikkan hitungan 13/18 staging.

## Antrean GitHub Actions E1 — 4 Desember 2026 WIB

[Run 47146603530](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47146603530) attempt 2 mempertahankan evidence gate SUCCESS. Job `144469344346` QUEUED tanpa log runner; akun FaridAzis menerima notifikasi review, tetapi tidak melihat tombol Review deployments dan API `pending_deployments` mengembalikan `[]` pada kedua attempt. `interop-staging` mewajibkan review FaridAzis, dengan Prevent self-review dan wait timer OFF. Run recovery sebelumnya berhasil pada environment yang sama. GitHub menunjukkan rerun [47146193656](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47146193656) menunggu run terbaru dalam grup `interop-02-staging`; pembatalannya tidak melepaskan job terbaru. Penyebab server belum terkonfirmasi. [Draf eskalasi GitHub Support](PM030-E1-GITHUB-SUPPORT.md) sudah siap. Minta mereka memeriksa transisi job ke deployment protection review pada kedua attempt. Lampirkan URL run, kedua job ID `144396372823` dan `144469344346`, environment `interop-staging` (ID `29009878740`), grup concurrency, serta respons `pending_deployments: []` yang diperoleh dari akun reviewer. Gate sukses dan status QUEUED tanpa log job mengisolasi masalah ke jalur sebelum runner memulai pekerjaan. Jangan ulangi run tanpa pemulihan approval atau perubahan material yang ditinjau.

## Aktivasi E1 setelah pemulihan antrean

[Run 47172432502](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47172432502) melewati approval pemilik dan evidence gate. Kedua Worker gagal pada validasi versi sementara setelah aktivasi. Wisata berhasil diaktifkan dalam jendela tersebut, tetapi runner berhenti sebelum membuat booking. [Artefak 15757908667](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47172432502/artifacts/15757908667) mencatat rollback tiga provider berhasil dan `cases: []`. Pemeriksaan kedua versi Worker yang gagal sekarang melaporkan nama pemeriksaan dan nama binding yang berbeda tanpa nilai. Worker pengganti diunggah tanpa promosi, keduanya diverifikasi sebelum promosi pertama, dan Wisata baru diaktifkan setelah Worker lulus. Runtime checks, approval, dan rollback tetap diwajibkan.

## Baseline pascarotasi

[Indeks bukti](evidence/pm030-postrotation-evidence-index-2026-12-04.json) memindahkan pin aktif ke Stay `3704bcef`, Trans `4edfc2f3`, dan Wisata `dpl_qWpsDn9wgC9GYCaMb1wyVBmZenDZ`. Bukti canonical closure lama tetap berlaku untuk jendela yang telah selesai. Bukti tersebut tidak dipakai sebagai ID deployment pascarotasi.

Runner E1 menyusun konfigurasi Worker dari binding versi aktif yang dipin dan menonaktifkan penggabungan variabel dashboard dari unggahan terbaru. Kedua timestamp dibawa persis jika memang ada pada baseline sah dan harus membentuk jendela yang sudah berakhir. Jika baseline tidak memuat keduanya, versi sementara juga tidak boleh memuatnya. Perbandingan binding dan nama secret tetap ketat sebelum promosi.

Workflow refresh fixture dan enam cursor memakai SQL SELECT dan approval `interop-staging`. Ia menggunakan bukti operator Wisata yang dipin untuk identitas alias; otorisasi mutasi tetap memerlukan pemeriksaan Vercel langsung di CI. Evidence gate E1 membaca ulang kepemilikan fixture tepat sebelum transaksi dan membandingkan enam cursor terhadap artefak historis yang dipin. E1 belum diantrekan kembali selama kredensial CI masih menghasilkan HTTP 403.

## E6 pada kandidat staging saat ini

| Provider | Bukti tersedia | Kebutuhan untuk eksekusi staging |
| --- | --- | --- |
| Stay | Controlled response loss staging pada kandidat lama dan scheduled recovery pada paket disposable kandidat saat ini | Workflow lama masih mengunci versi periode 1 Desember dan deployment Wisata dengan cancellation ON. Adaptasikan ke tiga baseline tertutup yang diverifikasi di atas dan gunakan fixture serta fault hook yang terikat pada satu booking. |
| Trans | [Disposable dua peer](evidence/pm030-trans-e6-two-peers-disposable-2026-12-03.json) mencatat dua upaya recovery, satu pembayaran dan refund rental 90% | Jalankan fault hanya pada hold sintetis yang dimiliki runner, buktikan recovery scheduler dan cleanup tanpa menghentikan peer untuk pengguna lain. |
| Wisata | Disposable paket 15628619813 membuktikan scheduled recovery dua kali dan pemulihan stok | Jalankan pada alias staging terisolasi dengan fault terikat pada satu booking dan verifikasi rollback terpisah dari perubahan alias maupun variabel proyek. |

Harness loopback `pm030-stay-e6-native-local.mjs` dan `pm030-wisata-e6-native-local.mjs` serta bukti [Stay](evidence/pm030-stay-e6-disposable-2026-12-03.json) dan [Wisata](evidence/pm030-wisata-e6-disposable-2026-12-03.json) memakai paket kandidat yang sudah direview. Mode recovery Stay bersifat opsional dan job staging E1 tidak memilihnya.

E6 memerlukan paket terlindungi tersendiri setelah E1 memulihkan baseline. Ketiga bukti disposable tetap dipakai tanpa menghitungnya sebagai PASS staging.

Runner E6 hanya boleh menjalankan satu booking sintetis per provider secara berurutan. Setelah E1, cocokkan kembali versi aktif dan binding database dengan bukti rollback serta ambil ulang pemeriksaan kepemilikan/ketersediaan hanya jika audit sudah lewat masa berlaku atau inventory berubah. Pembaca recovery Worker dan Wisata menolak antrian yang mempunyai booking lain dalam status pending. Runner harus menghentikan scheduler/fault hook, menyelesaikan booking miliknya, dan mengembalikan versi tertutup sebelum kasus berikutnya. `pm030-verify-e6-staging.mjs <evidence.json>` memvalidasi bukti ketiga provider, termasuk referensi tunggal, recovery terjadwal, refund 90% Trans, stok pulih dan pemulihan konfigurasi. Ia tidak melakukan transaksi atau menyatakan acceptance staging sendiri. Trans punya hook kandidat review [7bcdd8f](https://github.com/FaridAzis/jogjatrans-service/commit/7bcdd8fb3205613b549c3307e9d3b46a77c2796a) yang lolos [CI fokus](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47170002504). Hook hanya berlaku pada host staging untuk rental yang dipin, nama/nomor sintetis, kendaraan yang diaudit, dan line Wisata #66. Ia mengubah hasil lokal menjadi UNKNOWN setelah verifikasi konfirmasi berbayar peer. Recovery tetap memakai GET biasa. `runTransE6` di `pm030-trans-e6-staging.mjs` menjalankan checkout, replay, scheduler observation, pembatalan dan verifikasi stok setelah rollout berizin menyiapkan rental sintetis dan memasang ID-nya pada versi sementara. Kandidat ini belum dideploy. Workflow `pm030-trans-e6-package.yml` menyiapkan artefak build kandidat itu tanpa kredensial staging. Stay dan Wisata terus memakai paket yang sudah diverifikasi.

Wisata menggunakan hook bawaan kandidat `50442e8`, dengan run tag, satu booking milik akun sintetis dan dua hold Stay. Runner `--e6` membaca recovery booking tersebut dan berhenti bila antrean berisi booking lain. Stay memakai hook bawaan yang dipin ke ID booking dan dua tanggal Wisata. Wiring rollout yang mengaktifkan dan memulihkan versi/scheduler masih harus diselesaikan sebelum paket staging gabungan dapat diantrekan. Jangan memanggil cron Wisata secara manual tanpa meninjau cakupannya: endpoint itu juga menjalankan pemeliharaan retensi interop log.


## Catalog, independence, dan monitoring

Baseline staging menunjukkan outbox Stay dan Trans tidak memiliki sampel, sehingga empat arah berstatus `NO_SOURCE_SAMPLE`. Enam event Wisata tidak memiliki receipt yang cocok di inbox Stay dan Trans. Ini bukti receipt belum teramati sewaktu sync staging OFF dan belum membuktikan kegagalan autentikasi atau retry. Uji staging berikutnya memerlukan satu event sintetis yang ditandai per sumber, pembuktian kedua recipient, dan verifikasi cursor serta lag dalam jendela terpisah. Pengujian disposable 6/6 dipertahankan sebagai bukti pendukung. Gunakan `pm030-catalog-event-readonly.mjs --live <manifest.json>` untuk bukti autentikasi enam identitas peer, schema, pagination, dan replay dalam jendela GET yang disetujui. Gunakan `pm030-sync-inbox-observer.mjs --catalog-fixtures <evidence.json> <manifest.json>` sebelum dan sesudah replay, lalu `pm030-catalog-staging-evidence.mjs` untuk mencocokkan outbox dan inbox, mendeteksi receipt hilang atau tak terduga, dan merekam p95. Jaga kode arah `CATALOG_READ_<SUMBER>_TO_<PENERIMA>` di secret store. Bukti HTTPS dan receipt database keduanya diperlukan sebelum menyatakan enam arah PASS.

Fixture katalog yang dipilih adalah Stay `R0802`, Trans `SCOOPY`, dan Wisata `66`. Simpan tiga cursor outbox sebelum persiapan fixture dalam `after` pada manifest approval UTC. Setelah satu perubahan sintetis yang disetujui per sumber tercatat, `pm030-sync-inbox-observer.mjs --prepare-catalog-fixtures <manifest-baru.json> <approval.json>` membaca SELECT saja dan menolak nol atau lebih dari satu event untuk resource dalam jendela tersebut.

| Sumber ke penerima | Secret checker yang harus disuplai dari secret store |
| --- | --- |
| Stay ke Trans | `CATALOG_READ_STY_TO_TRN` |
| Stay ke Wisata | `CATALOG_READ_STY_TO_WIS` |
| Trans ke Stay | `CATALOG_READ_TRN_TO_STY` |
| Trans ke Wisata | `CATALOG_READ_TRN_TO_WIS` |
| Wisata ke Stay | `CATALOG_READ_WIS_TO_STY` |
| Wisata ke Trans | `CATALOG_READ_WIS_TO_TRN` |

Nilai keenam masukan adalah kredensial peer yang sesuai dari reader map yang sudah disetujui. Endpoint katalog menggunakan autentikasi feed peer yang sama; dedicated JogjaTrip reader maupun token Interop Log tidak memberi akses ini. Bukti kepemilikan fixture bukan persetujuan mutasi. Belum ada perubahan fixture, provisioning kredensial, ataupun replay staging.


`runIndependenceCase` di `pm030-independence-staging.mjs` menjalankan pengujian booking mandiri Stay/Wisata dengan pembayaran simulasi lalu refund, serta rental Trans dengan pembayaran pickup tetap unpaid sampai cleanup. Runner melewati provider yang diisolasi, memeriksa isolasi sebelum setiap booking, menuntaskan cleanup booking, dan memanggil pemulihan baseline dalam `finally`. Operator masih harus memasok kontrol isolasi/pemulihan staging dan cleanup unpaid Trans yang spesifik, dalam workflow yang diotorisasi. PR-16 memerlukan tiga bukti terpisah: Trip OFF, satu provider OFF, dan Monitor OFF. Cocokkan bukti dengan `pm030-formal-independence-evidence.mjs <evidence.json>`; pemeriksa menolak booking yang digunakan ulang atau di luar interval isolasi. Eksekusi pada staging dan pemulihannya memerlukan otorisasi tersendiri.

Jalankan `pm030-monitor-24h.mjs <approval.json> <new-output-dir> <expected.ndjson>` pada awal jendela setelah konfigurasi stabil. Collector internal mencatat enam arah per menit pada host 24 jam, menulis receipt dan telemetri scheduler secara terpisah, serta menggunakan ledger sumber independen untuk menghitung gap, event hilang, duplikasi dan p95. `pm030-worker-origin-evidence.mjs <probes.ndjson> <sync-telemetry.ndjson> <pinned-ledger.json>` mencocokkan canonical event persis dengan percobaan scheduler dan pemulihan. Observasi bersama 12 arah membutuhkan bukti Trip; reporter tetap menerima mode joint secara default. Baseline enam arah bukan observasi berkelanjutan. Rotasi Interop Log telah selesai. Gunakan bukti pascarotasi yang dipin di atas. Production dan I6 NO-GO.
