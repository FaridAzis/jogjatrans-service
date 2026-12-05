# Serah-terima P0 provider kepada JogjaTrip dan PM — 6 Desember 2026

**Sifat dokumen:** indeks evidence yang telah ada, TANPA transaksi baru, tanpa perubahan runtime, dan TANPA menaikkan status acceptance formal secara sepihak.

**Status inti terverifikasi:** 18/18 cakupan API internal provider punya bukti uji dengan tingkat bukti berbeda; Window A booking GET-only PASS 24/24 checks dan CLOSED 3/3; tidak sama dengan 24/24 E1–E6 formal empat origin. Kebutuhan formal yang masih terbuka dipisahkan pada akhir dokumen.

## A. Indeks E1–E6 dari tiga origin provider (18 kasus)

Tabel di bawah **mengutip status API dan URL asli** dari [matriks resmi provider](./PM030-REAL-ACCEPTANCE-MATRIX.md), bukan klaim 18 kasus browser atau 24 formal acceptance. Sebagian artifact dari percobaan E6 sebelumnya berasal dari workflow yang kesimpulan keseluruhannya FAIL; **verifikasi sukses E6 gabungan terbaru ada di [run #47354651795](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47354651795), job protected-e6-window SUCCESS, log `PASS_STAGING_E6_ALL_ORIGINS`**. Pengambilan bukti resmi pilih run final SUCCESS ini, jangan menjadikan run FAIL sebagai hasil PASS menyeluruh.

| Provider | Skenario | Status API (bukan formal) | Bukti dan catatan spesifik |
|---|---|---|---|
| STY | E1 primary + two lines per peer, one checkout, vouchers/allocation | PASS_API_ONLY | [47305087606, artifact 15825927874](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47305087606/artifacts/15825927874). `STY-HB-C8B7F73B1EF6703E`. Simulated payment Rp5,360,000, refund Rp5,276,000, stock and closed deployment restored. |
| STY | E2 sold-out hold and new consent | PASS_API_BROWSER_RECEIPTS | [46608608792](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46608608792), 15/15, actual competing ticket, revised consent, payment/refund, D1 and receipt screenshots |
| STY | E3 any price change requires explicit consent | PASS_API_ONLY | [46605608885](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46605608885), [46606581432](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46606581432): +1 IDR, explicit review consent, safe unpaid abandon, journal and stock |
| STY | E4 payment failure releases holds | PASS_API_ONLY | [46609319097](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46609319097), 9/9, isolated D1 payment failpoint, released actual ticket hold, no charge, replay, both stocks, trigger removed |
| STY | E5 partial refund by actual provider policy | PASS_API_ONLY | [46606581432](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46606581432): 755000 refund, exact existing paid order, replay and durable journals |
| STY | E6 peer outage/unknown confirmation, reconcile without duplicate | PASS_API_SCOPED_SCHEDULED_RECOVERY | [47313268386, artifact 15830092246](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47313268386/artifacts/15830092246). `STY-HB-46ECC6DFB7803F5E`. Controlled loss of a genuine Wisata confirmation response, one native scheduler recovery attempt, one Rp4,520,000 simulated payment and full refund, restored stock, cron, and deployment. Independent network outage evidence remains a separate formal test. |
| TRN | E1 primary + two lines per peer, one checkout, vouchers/allocation | PASS_API_ONLY | [46808089945](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46808089945), four actual lines, one payment Rp11,230,000, refund Rp11,209,000, both replays and stock restored; [independent Wisata Turso journal PASS 46840502422](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46840502422); browser/event evidence pending |
| TRN | E2 sold-out hold and new consent | PASS_API_ONLY | [46646515627](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46646515627), exact sold-out hotel, consent rejection, explicit unpaid abandonment, journal and stocks restored; paid revised checkout not exercised |
| TRN | E3 any price change requires explicit consent | PASS_API_SCOPED_STALE_QUOTE | [46651551527](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46651551527): exact consumer quote +1, actual hotel hold, price mismatch, renewed consent required, release, unpaid cancellation, cache restored |
| TRN | E4 payment failure releases holds | PASS_API_ATOMIC_ROLLBACK | [46651551527](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46651551527): exact D1 trigger, actual hotel HOLD released, no payment, replay, trigger removed, both stocks restored |
| TRN | E5 partial refund by actual provider policy | PASS_API_READONLY_RECONCILIATION | [46802947889](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46802947889) actual transaction; [46804099221](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46804099221) successful final read-only audit, 90% rental refund, one payment, two hotel refunds, replay and stocks restored |
| TRN | E6 peer outage/unknown confirmation, reconcile without duplicate | PASS_API_STAGING | [47354651795](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47354651795), [artifact 15851828499](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47354651795/artifacts/15851828499). Fixture TRN-RT-F33DAF0593. Both capabilities and exact offers passed. One Rp4,180,000 payment with two HOLDs remained unchanged after replay following scheduled recovery. Recovery took one attempt. Rental refund Rp153,000 of Rp170,000 (90%), total refund Rp4,163,000. Stock restored, scheduler removed, rollback 3/3, canonical journal prefixes preserved, six inbox cursors unchanged. |
| WIS | E1 primary + two lines per peer, one checkout, vouchers/allocation | PASS_API_ONLY | [47305087606, artifact 15825927874](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47305087606/artifacts/15825927874). `WIS-WJ-XTIWEPMJ`. Simulated payment Rp5,930,000, refund Rp5,888,000, stock and closed deployment restored. |
| WIS | E2 sold-out hold and new consent | PASS_API_ONLY | [46637771567](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46637771567): actual R0802 last-unit competition, Rp4,010,000 revised to Rp10,000 with explicit consent, refund and stock restored |
| WIS | E3 any price change requires explicit consent | PASS_API_ONLY | [46600694590](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46600694590): +1 IDR, released, declined, stock restored; browser/event evidence pending |
| WIS | E4 payment failure releases holds | PASS_API_ONLY | [46636845466](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46636845466): actual rollback, one hotel HOLD released, no charge, stock restored |
| WIS | E5 partial refund by actual provider policy | PASS_API_ONLY | [46600694590](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46600694590): 755000 refund, voucher/journal/replay/stock; browser/event evidence pending |
| WIS | E6 peer outage/unknown confirmation, reconcile without duplicate | PASS_API_STAGING | [47349133085](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47349133085), [artifact 15848667780](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47349133085/artifacts/15848667780): WIS-WJ-K74QOHLP, one scoped authenticated cron handler invocation, recovery completed on one attempt, full Rp5,510,000 refund, stock restored, phase rollback verified, canonical journal prefixes preserved and six inbox cursors unchanged. |

## B. Evidence screenshot/UI yang sudah ditemukan pada artifact GitHub

Semua artifact berikut **masih tersedia / `expired=false` pada pemeriksaan 5 Desember 2026**. File PNG telah ditinjau secara fisik melalui arsip asli, bukan disimpulkan dari nama artifact.

| Aplikasi/bukti | Artifact asli | Konten yang benar-benar tersedia | Batasan |
|---|---|---|---|
| STY/TRN/WIS antarmuka staging publik | [15688469020](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47045294161/artifacts/15688469020) — workflow **SUCCESS** | 6 PNG desktop/mobile (STY, TRN, WIS), lebar desktop 1440px | **Konten halaman publik**, bukan bukti checkout transaksi atau address bar browser |
| JogjaStay (checkout handoff/receipt) | [15628800257](https://github.com/FaridAzis/jogjastay-hotel-service/actions/runs/46921036648/artifacts/15628800257) — workflow **SUCCESS** | 6 PNG @1280px: inbound valid, outbound to Trans/Wisata, origin selection/review/receipt | Evidence UI/fixture; tidak otomatis membuktikan transaksi staging nyata |
| JogjaTrans (checkout/invoice/receipt) | [15629305699](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46921003571/artifacts/15629305699) — workflow **SUCCESS** | 7 PNG @1280px: `transport-origin-invoice.png`, receipt, review, selection, error/unknown confirmation | Evidence UI/fixture; detail invoice perlu dicocokkan ke transaksi/log aktual |
| JogjaWisata (refund/review) | [15930556159](https://github.com/FaridAzis/jogjawisata-service/actions/runs/47513659464/artifacts/15930556159) — workflow **SUCCESS** | 12 PNG @1280px, termasuk `wisata-partial-refund.png`, event review dan confirmation failed | Evidence UI/fixture; jangan disalahartikan sebagai semua 6 acceptance formal WIS |

**Catatan visual:** lebar >=1280px terpenuhi pada keempat arsip; PNG yang diperiksa adalah **tangkapan halaman tanpa address bar**. Jika persyaratan penyerahan mensyaratkan address bar, tanggal, correlationId dan zoom 100%, status screenshot final **BELUM LENGKAP**; butuh capture/metadata tambahan lewat Cloud Browser/Work dengan akses resmi, bukan manipulasi gambar.

## C. Bukti data, refund, jurnal dan log

- [STY+WIS E1 staging origin nyata, run #47305087606 SUCCESS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47305087606), [artifact 15825927874](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47305087606/artifacts/15825927874): pembayaran simulasi, pengembalian dana dan stok 2 origin.
- [TRN E1 staging run #46808089945](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46808089945), [audit penerimaan Wisata independen #46840502422](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46840502422): payment/refund tersimulasi dan stok kembali, cocokkan correlationId pada log asli.
- [E6 staging tiga provider run #47354651795 SUCCESS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47354651795), [artifact 15851828499](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47354651795/artifacts/15851828499): recovery, perlindungan double payment, kebijakan refund dan rollback; **job scoped** mencatat `PASS_STAGING_E6_ALL_ORIGINS`.
- [Window A booking GET-only JogjaTrip #47528597803 SUCCESS](https://github.com/Sapexxx/jogjatrip-itinerary/actions/runs/47528597803), [artifact 15935794705](https://github.com/Sapexxx/jogjatrip-itinerary/actions/runs/47528597803/artifacts/15935794705): 24/24 GET check PASS, auth, schema, pagination, cursor, replay, no business write.
- [Pascapenutupan provider #47529138176 SUCCESS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47529138176), [artifact 15936039314](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47529138176/artifacts/15936039314): STY 128, TRN 56, WIS 78 = 262 event (count + upper), stok 3/3, cursor 6/6, canonical OFF 3/3. Runner Vercel metadata 403 tetap transparan; status WIS alias/env diverifikasi terpisah oleh koneksi resmi Vercel.
- [Dokumen teknis Window A yang ditutup](./PM030-WINDOW-A-CLOSURE-2026-12-05.md) dan [komentar penutupan pada issue JogjaTrip #65](https://github.com/Sapexxx/jogjatrip-itinerary/issues/65#issuecomment-7439394379).

## D. Interop Monitor dan hal yang belum dapat diklaim selesai

- **Interop Monitor akses staf:** belum ada sesi staf terverifikasi atau tangkapan monitor langsung di indeks ini. Tidak ada login/credential di dokumen ini. Tetapkan `PENDING_AUTHORIZED_STAFF_CAPTURE` bila operator yang berwenang belum tersedia; jangan mengarang layar monitor.
- **Screenshot final browser dengan address bar, zoom 100%, timestamp dan correlationId:** `PENDING_VISUAL_COMPLETION`. Screenshot fixture di bagian B tetap bermanfaat untuk laporan UI/UX, **bukan** seluruh bukti pembayaran/stok formal.
- **Acceptance formal E1–E6 x 4 aplikasi:** belum 24/24 PASS, khususnya TRP E1–E6 6 sel masih `PENDING_NOT_RUN` pada matriks internal. Kinerja provider 18 API tidak boleh diubah menjadi 18 formal PASS tanpa browser, event, dan signoff.
- **3 independence test formal (STY/TRN/WIS dengan Trip OFF):** masih `PENDING` meski ada audit independen spesifik TRN–WIS; beda kriteria.
- **Sinkronisasi manual/Window B, observasi 24 jam, dan I6 production:** P1, belum PASS, NO-GO. Penundaan pelaksanaan **tidak menghapus kewajiban**.

## E. Serah terima untuk PM / pengumpulan akademik

1. Gunakan tabel A sebagai lampiran hasil API internal per E1–E6, bukan 24 kasus formal.
2. Gunakan arsip screenshot bagian B sebagai bukti fungsi/antarmuka dan tandai screenshot final yang masih dibutuhkan.
3. Gunakan bukti transaksi/log bagian C sebagai bukti faktual tanpa mengulang mutasi staging.
4. Lengkapi evidensi Interop Monitor hanya melalui akses staf berwenang bila tersedia.
5. Cantumkan seksi batasan penelitian: formal E2E, independence, 24 jam, dan I6 belum selesai; laporan akademik fokus implementasi serta pengujian staging terverifikasi.

**Tidak melakukan:** mengubah kode, deployment, runtime flag, token/secret, production, integrasi, manifest acceptance menjadi PASS, atau menghidupkan kembali canonical.

