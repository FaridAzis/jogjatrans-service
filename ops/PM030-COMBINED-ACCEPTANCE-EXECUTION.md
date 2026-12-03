# Combined acceptance execution — remaining gates only

## Active checkpoint — 3 December 2026

Use the closed staging versions from rollout 47038256490, artifact 15686614588,
recorded in [the canonical event window runbook](PM030-CANONICAL-EVENT-WINDOW.md).
Keep the canonical GET-only window and the internal transaction window separate.
Close and verify the feed before proceeding to transaction review.

Audit 47046343524, artifact 15691596091, passed read-only. Admission with
the public preflight artifact 15688469020 selected 21, 23, 25 and 27 February
2027. Verify inventory immediately before any approved transaction.
H08/R0801–R0802 have unrelated history, so use only approved fresh slots.
HONDA_VARIO_125 and NMAX are primary rental candidates and SCOOPY is reserve.
All three had zero overlapping commitments and zero unrelated history in the
audit. Wisata #66 is an isolated fixture with capacity one. Reuse a slot only
after terminal evidence and restored inventory from the prior case.

Stay E1, Wisata E1, Stay E6, Trans E6 and Wisata E6 remain outstanding for
complete staging evidence. Use exactly one simulated payment per case.
Paid qualifying Trans rental refunds use **90%**, including rental add-ons.
The admission verifier checks candidate selection and business evidence.
Before queuing protected approval, the live drivers must still prove scoped
peer failure, real recovery and per-case cancellation, inventory restoration,
and rollback on the active versions. No transaction run has been queued.

## Driver HTTPS dan bukti yang masih diperlukan

- `node ops/pm030-staging-e1.mjs STY <admission.json> 2027-02-21 2027-02-23`
  memakai R0801, dua model Trans yang diaudit, dan dua tanggal berbeda untuk
  kuota Wisata #66. `node ops/pm030-staging-e1.mjs WIS <admission.json> 2027-02-25`
  memakai tiket #66, R0801/R0802 dan dua model Trans. Driver menjalankan checkout,
  replay, alokasi, cek bukti voucher, pembatalan dengan refund Trans 90% dan
  pemulihan stok. Driver hanya dapat dijalankan setelah runner terlindungi
  memverifikasi metadata deployment sementara, flag event OFF, window transaksi,
  dan menyediakan kredensial control plane dari environment. Lamanya jendela
  maksimal dua jam dengan waktu minimum 10 menit untuk cleanup sebelum bayar.
  Tes lokal pada adaptor HTTP memakai respons sintetis. Evidence HTTPS driver
  perlu dilengkapi jurnal transaksi/rollback sebelum matriks berubah.
- Stay E6 memakai existing response-loss hook yang mengikat booking terseleksi,
  khususnya baris pertama Wisata #66. Legacy runner memanggil rekonsiliasi manual
  dan mematok alias lama. Untuk bukti recovery terjadwal, siapkan versi sementara
  setelah booking ID diketahui, verifikasi queue hanya berisi booking sintetis,
  kemudian cocokkan lease/attempt dan hasil sebelum cleanup.
- `node ops/pm030-staging-e1.mjs WIS <admission.json> 2027-02-27 --e6`
  menjalankan dua baris hotel pada fixture #66 dengan tag run yang cocok,
  memverifikasi replay pada pembayaran yang sama, dan menunggu pemulihan
  terjadwal. Runner hanya membaca journal recovery dari Turso dan memerlukan
  attempt tersimpan serta hold/reference tetap sama. Peluncur scheduler
  terlindungi masih harus dihubungkan. Endpoint cron memproses beberapa job,
  jadi buktikan tidak ada recovery milik pengguna lain sebelum pemanggilan
  atau gunakan basis data terisolasi. Test disposable tetap bukti lokal.
- Trans E6 memakai gangguan provider yang disuntikkan oleh harness disposable.
  Kandidat staging saat ini tidak mengekspos fixture gangguan setara yang dapat
  dibatasi ke satu reservasi. Gunakan jalur recovery terisolasi yang dapat
  membuktikan scope sebelum memasukkan kasus ini ke paket approval.
- `node ops/pm030-sync-inbox-observer.mjs --catalog <evidence.json> <approval.json>`
  mencocokkan outbox dengan inbox untuk enam arah melalui SELECT D1/Turso.
  Scope approval `INTERNAL_PROVIDER_CATALOG_INBOX_READ_ONLY`, jendela lampau
  maksimal dua jam, dan `PM030_CATALOG_INBOX_APPROVED=true` diperlukan.
  Bukti delivery tidak menggantikan uji GET peer HTTPS dan scope enam identitas.
- Independence formal masih memerlukan eksekusi tiga alur tanpa JogjaTrip.
  Pertahankan enam PNG asli di artifact 15688469020 untuk PM. Ambil bukti browser
  transaksi saat window yang disetujui. Gunakan collector enam arah internal
  dan reporter untuk observasi 24 jam setelah scope disetujui; empat aplikasi
  memerlukan data tambahan JogjaTrip dan ledger sumber untuk 12 arah.

## Historical checkpoint — 2 Dec 2026, 15:40 WIB

- Use only final closed staging candidates Stay 79f076eb8ef98fd9a31c0c4f9f02fea33084ca4a / Worker version 749563ab-3b93-4855-8260-055f102c9960; Trans 3f27621ffe6bd172b4e9f2b2045c0053fda9d2f0 / Worker version 2b452d16-e6fe-4194-a306-d2137e8bf562; Wisata e92f389068f1ff1e229451b00fe1cff13e1e9b45 / dpl_79prvGtb87XGmbrfQSaCVx6Bqis2. Rollout 46828609812 PASS. Reuse reviewed artifact 15574447424; no redundant build or previous successful test. Verify runtime identity before any change. Existing legacy window scripts pin older versions, expect different flag states and rebuild; **do not execute as-is**.
- Trans 90% paid refund policy verified (46804099221); Trans E1 four-line remote PASS (46808089945), independent Wisata receipt audit PASS (46840502422). No repeat solely for proof already present. Five provider API cases remain: STY/WIS E1 and STY/TRN/WIS E6 (two partially proven). Formal joint 0/24 and three independence tests pending. Use local disposable PASS 46816599784 as reference only.
- The two teams agreed to canonical event GET-only on 2026-12-02 09:00–11:00 UTC, conditional upon credential installation, map preservation and activation approval. All transaction gates and scheduler remain OFF during this window. No transaction testing, new fixture or overlapping acceptance activation. The actual credential values are not available in this repository and must never be committed. Offline utility `node ops/pm030-merge-reader-map.mjs --self-test` validates the preservation algorithm; actual original maps and three independent reader tokens must be handled by authorized operators through a secure store. No automatic rotation of an existing itinerary reader. No live GET or activation until both parties confirm installation. If the window cannot be met, reschedule.
- After the GET-only phase and separate transaction authorization, adapt the remaining E1/E6 runner to exact active candidates, fixture ownership, per-line payment/refund and rollback. A live runner for these five cases is not yet ready. Keep all historical evidence. Production/I6 NO-GO.

Prerequisites: 46598834334 PASS and restored; closed reviewed Stay d6c4834, Trans 151074b1, Wisata ac67fe7. No production mutation. Keep all current secrets in their protected environment, never copy or log values.

## Single coordinated activation window

- Before any writes: verify exact isolated Cloudflare D1 names/IDs, Vercel project and dedicated Turso host, exact deployment SHAs, approved contract 2b6e8f2, six distinct provider transaction identities and separate event readers; existing synthetic inventory only, no unrelated customer records. Verify migrations are additive and available; inventory before, order/payment/cancellation counts before; record redacted flag/secret-name inventory. Verify that the active Trans refund configuration enforces the PM-approved 90%. Check capability/price/stock/consent/cancel proof before any paid origin. If unresolved stop before enabling paid checkout. Do not bypass protected environment review. Keep existing webhooks off.
- Enable cancellation/compensation first, then simulated provider confirmation, then native origin checkout flags: Stay LODGING_SIMULATED_PAYMENT_ENABLED, INTEROP_CANCEL_ENABLED, HOTEL_ORIGIN_CANCEL_ENABLED, TRANSPORT_INTEROP_ENABLED, TRANSPORT_SIMULATED_PAYMENT_ENABLED, WISATA_INTEROP_CHECKOUT_ENABLED, HOTEL_ORIGIN_CHECKOUT_ENABLED; Trans INTEROP_CANCEL_ENABLED, INTEROP_CANCEL_REFUND_PERCENT (approved), INTEROP_SIMULATED_PAYMENT_ENABLED, RENTAL_ORIGIN_CANCEL_ENABLED, HOTEL_DIRECT_BOOKING_ENABLED, WISATA_DIRECT_BOOKING_ENABLED, RENTAL_ORIGIN_CHECKOUT_ENABLED; Wisata INTEROP_CANCEL_ENABLED, BASKET_CANCEL_ENABLED, ADDON_ENABLED. Verify each runtime capability instead of assuming flags imply support. Correlation/review/log/recovery gates require their documented dependencies and monitoring plan. Canonical event reader credentials already proven. Use only exact HTTPS staging origins.
- Batch E1–E6 for each origin, 18 provider cases; Trip operator executes six Trip cases using same pinned contract, then turn off Trip booking in its isolated staging only and execute three independence E1s. Keep each case unique and sequential on dedicated synthetic inventory. E1 two lines per peer, one payment, exact allocation, four vouchers, before/after stock and actual event receipt by two other providers. E2 sold-out hold, new consent and no charge. E3 stale expected price +1, no charge, release, old/new price consent. E4 actual simulated failed payment with all holds released, no duplicate. E5 policy-based paid partial refund, journal, exact reversal, replay and GET. E6 scoped peer outage/unknown, not sold-out, reconcile using same idempotency key, never duplicate. Collect browser screenshots and redacted logs, API evidence and durable journals; unknown mutation requires owned-record reconciliation before any retry. Never inject failure into shared public production or unrelated traffic.
- Cleanup each exact synthetic booking using supported origin cancellation/release/reconciliation; preserve audit history; require no outstanding paid/unknown/held case before closing gates. If uncertain preserve recovery/cancel path and escalate exact fixture; do not disable it or delete history. Restore exact flags and approved closed deployments, verify inventory and no unrelated changes. No global 50% synthetic policy. Do not mark any official cell PASS until its exact real evidence is available.
- Separate live 24-hour observation for all four systems, Workers p95 <=5 min, Wisata measured actual platform lag, and PM/owner final sign-off. All production release flags remain off until independent approval.

Current hard blockers: real E1/E6 remaining, Trip operator's isolated staging authorization/evidence, 24h observation. Trans approved refund 90% and actual origin E5 PASS (46804099221), unpaid Rp0. The provider prerequisite tests are complete; no further repetitive diagnostics workflow should be triggered unless a new acceptance case actually fails.

## Package 2 checkpoint, 2 Dec 2026

Use pinned Stay c64d6d9 / ac2919a0-23f7-4c50-a349-4c0a89042350, Trans 3c1241b / b8a9c596-354e-49a5-9ed0-c33266409368, Wisata ca843d5 / dpl_FHJb2nfaEL1cEh5sX5prvkhEAhqj. E5 final audit artifact 15568538327 confirmed. All transaction flags closed. Do not repeat E5. For E1 use existing proven local four-line fixture semantics, update Trans request to `simulated_prepaid`, verify actual provider-side refund policy and cancellation journals before opening paid window. Start with exact source/fixture compatibility gate, then one protected staging window per safely combined batch. Do not copy obsolete closed version or expect unchanged hotel booking count after confirmed holds; preserve immutable order state and derive final cancellation from journal. No new mutation until runner verifies all three scoped identities, stock, exact runtime flags and safe cleanup. E6 independent outage needs scoped fault injection, no global provider outage. No production changes.
