# Pemetaan status JogjaTrans

Kandidat untuk tinjauan pemilik sistem dan PM. Acuan kontrak adalah [PR JogjaTrip #43, commit 07a0661](https://github.com/Sapexxx/jogjatrip-itinerary/blob/07a066190dbd2339092a1ba0ec4496a8cbdbe48c/docs/STATUS_VOCABULARY.md). Persetujuan tabel ini diperlukan sebelum feed mengumumkan `schemaVersion: "1"`.

### Pesanan asal

Pembacaan berasal dari `rental_origin_orders`, `rental_origin_items` dan `rental_origin_refunds` oleh [origin_checkout.rs](../src/origin_checkout.rs). Kolom kanonik menjelaskan proyeksi yang harus dipakai pada integrasi. API kandidat masih mengirim status jurnal pada `status`.

| Bukti lokal | orderStatus | Arti bagi pelanggan |
| --- | --- | --- |
| Belum ada baris keranjang; tampilan mengirim NONE | draft | Pilihan belum dibayar |
| PREPARING, pembayaran unpaid | awaiting_payment | Menyiapkan pilihan |
| PAID_CONFIRMING, UNKNOWN, UNKNOWN_BEFORE_PAYMENT, RECOVERING | pending_confirmation | Sedang dipastikan. Periksa kembali hasil reservasi |
| PARTIAL setelah pembayaran; ada baris CONFIRM_FAILED | partially_fulfilled | Sebagian terkonfirmasi; periksa bukti dan pengembalian tiap baris |
| CONFIRMED dan induk paid; semua baris memiliki bukti konfirmasi mitra | paid | Pembayaran dan reservasi tercatat |
| REVIEW_REQUIRED sebelum pembayaran | draft | Persetujuan dan pilihan baru diperlukan |

Selama hasil satu baris masih tidak pasti, jangan menampilkan baris itu sebagai berhasil ataupun menjanjikan refund. Status RECOVERING hanya mencatat percobaan rekonsiliasi. Pembatalan penuh induk berbayar dan penjadwalan cek status per dua menit sampai 30 menit masih memerlukan implementasi.

### Reservasi dan pembayaran per baris

| Sumber bukti | reservationState dan label | paymentState dan label |
| --- | --- | --- |
| Hold aktif pada interop_holds | awaiting_payment · Ditahan | unpaid · Belum dibayar |
| Hold melewati expires_at_ms sebelum konfirmasi | expired · Kedaluwarsa | Gunakan bukti pembayaran terpisah; penyedia Trans saat ini mengirim unpaid |
| Hold menjadi reserved dan rental tercatat | reserved · Terkonfirmasi | Baca rental_booking_options.payment_status. Nilai unpaid tetap Belum dibayar. Nilai paid adalah pembayaran tercatat; receipt menentukan pembayaran mitra simulasi |
| RELEASE terbukti pada hold aktif, wire 0.2 mengirim cancelled | released · Dilepas | unpaid · Belum dibayar |
| Rental dibatalkan staf | cancelled · Dibatalkan | Pertahankan pembayaran tercatat sampai terdapat bukti refund |
| Add-on CONFIRMED di origin | reserved · Terkonfirmasi | paid · Dibayar (simulasi). origin_paid memeriksa reference, amount, method dan kode voucher |
| Provider mengirim not_applicable pada reservasi lama | Ikuti reservasi dari provider | not_applicable · Tidak ada pembayaran; refundAmount 0 bila pembatalan diizinkan |
| Tidak ada bukti terminal untuk CONFIRM_UNKNOWN atau RELEASE_UNKNOWN | Belum diketahui; tampilkan Sedang dipastikan | Data lokal tidak membuktikan pembayaran di mitra |

Hasil GET lama `cancelled` tanpa riwayat operasi mengikuti jawaban penyedia. State internal RELEASED juga dipakai ketika GET menemukan hold kedaluwarsa saat kompensasi. Pertahankan perbedaan tersebut ketika menyusun event. Status kegiatan staf `recorded`, `contacted` dan `confirmed` menggambarkan pemenuhan rental; ketiganya bisa memegang unit yang sudah dipesan. Penagihan dibuktikan sendiri lewat opsi pembayaran dan jurnal. Lihat [interop.rs](../src/interop.rs) dan [skema D1](../db/schema.sql).

### Settlement, cancellation, refund dan sinkronisasi

| Dimensi | Bukti yang ada di kandidat | Kriteria proyeksi dan pekerjaan tersisa |
| --- | --- | --- |
| settlementState | origin_view menghitung allocatedTotal dari rental yang dibayar dan baris CONFIRMED. Sisa dicatat sebagai pendingAllocation | allocated untuk alokasi yang terbukti. Reversal karena cancel memerlukan bukti provider dan nilai refundAmount. Jurnal reversal per baris belum ada |
| cancellationState | Pembatalan staf berlaku untuk rental tanpa keranjang asal. Hold aktif memiliki operasi release | Pembatalan rental yang berhasil memberi done untuk rental itu. Permintaan yang akhirnya ditolak memberi rejected. Propagasi requested/done/rejected kepada mitra berbayar belum tersedia |
| refundState | rental_origin_refunds menyimpan bukti refund penuh baris CONFIRM_FAILED. origin_view mengirim refunded untuk baris itu | none sebelum refund diminta dan done setelah dicatat. pending memerlukan permintaan yang benar-benar tersimpan. Kebijakan cancel berbayar yang memberi 0 < refundAmount < harga baris harus menghasilkan partially_refunded, bukan refunded |
| syncState | Pembacaan event staf melaporkan ok, unavailable atau disabled; inbox menyimpan sequence yang diterima | current perlu bukti feed mutakhir. hasMore atau keterlambatan perlu ditindaklanjuti; kegagalan pembacaan harus dicatat. Belum ada state current/lagging/failed persisten beserta pengukuran p95 |

Nominal refund penuh per baris berarti `paymentState=refunded`. Bila induk yang dibayar mencakup baris lain yang tetap berlaku, nominal bersih membedakan refund penuh dan sebagian atas induk. Nominal 0 pada pembatalan baris berbayar mempertahankan paid. `paymentState=failed` perlu bukti kegagalan pembayaran, sedangkan `expired` pada wire lama perlu konteks operasinya.

Feed lama mengekspor status mentah dari rental_bookings beserta paymentState. Proposal kanonik memerlukan riwayat operasi hold, konfirmasi, release, kedaluwarsa, cancel dan perubahan pembayaran. [Pembaca dan penerbit feed](../src/booking_events.rs) serta trigger D1 saat ini baru menutup sebagian transisi.

### Candidate incoming cancellation (flag off)

`db/interop-cancellations.sql` adds an immutable-by-API refund journal without rewriting legacy `rental_booking_options`. GET reads the journal for cancelled partner holds. Legacy unpaid returns `not_applicable` and zero; paid requires a matching simulated receipt and explicit `INTEROP_CANCEL_REFUND_PERCENT` (0–100). No percentage is presumed approved. Cancellation is restricted to dates before rental start in WIB. Do not enable until policy, canonical event projection, customer-facing status and staging acceptance are complete. Original payment receipt remains historical evidence, not net payment state.

## Candidate runtime projection

Origin responses preserve legacy fields and add orderStatus, order.canonical and addons[].canonical. Unknown reservation/payment evidence remains null; pending cancellation is not success. The revision endpoint exposes scoped syncState and timestamps when enabled; four-minute freshness is a conservative candidate threshold, not measured SLA. Approval and staging evidence remain mandatory. Primary and per-line cancellation journals now exist behind disabled-by-default flags.

### Cancellation receipt wire compatibility
Install `db/interop-cancel-wire.sql` before enabling cancellation. New unpaid legacy cancellations expose `unpaid` with zero refund; historical cancellation journal results remain unchanged. The canonical journal retains its no-payment classification `not_applicable`. Scoped GET after cancellation exposes the original simulated receipt with persisted timestamp and the journal refund amount; no voucher is exposed. Capability requires the wire migration and explicit approved refund policy. No production feature or version activation is implied.
