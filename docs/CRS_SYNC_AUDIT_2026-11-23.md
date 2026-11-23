# Audit terpadu JogjaTrans dan sinkronisasi CRS — 23 November 2026

## Sumber kebenaran dan kontrak
- **Kamus CRS lintas layanan**: `crs-vocabulary.json` v0.1.1 pada repository JogjaTrans. Dokumentasi ini menjelaskan perubahan yang harus diteruskan ke tim; perubahan di provider lain tidak dianggap otomatis terjadi hanya karena source JogjaTrans sudah diperbarui.
- **Transport-trip / TR-**: `paymentState=not_applicable`, karena alur legacy tersebut tidak memiliki pembayaran di JogjaTrans. Kunci `statusMappings.paymentState.transport` dipertahankan sebagai alias lama khusus trip; konsumen baru memakai `transportTrip`.
- **Vehicle-rental / RT-**: `paymentState=unpaid` sampai staf yang terautentikasi mengonfirmasi dana diterima; sesudah itu `paid`. Catatan `paid` adalah verifikasi **manual saat serah terima**, bukan payment gateway, QRIS dinamis atau transaksi lintas penyedia. Gunakan `vehicleRental` pada kamus.
- **Cek rental**: pelanggan memakai `POST /api/v1/rentals/lookup` dengan kode booking dan nomor HP, hanya membaca ringkasan data. Add-on tetap memakai token internal untuk menyimpan pilihan; halaman tidak mengungkapkan token. Reservasi trip lama TR- tetap memakai kode privat sebelumnya.
- **Hotel/Wisata sebagai add-on**: JogjaTrans membaca katalog mitra, memvalidasi ID dan wilayah, lalu menyimpan **minat** di D1 JogjaTrans. Ini tidak sama dengan booking Hotel/Wisata, tidak menjamin harga atau kuota, dan tidak menggunakan `parentRef` atau transaksi milik penyedia mitra. Tombol mitra membuka aplikasi penyedia.

## Yang boleh disebut dalam laporan dan BPMN

| Kegiatan | Status yang dapat diklaim |
| --- | --- |
| Booking rental, status dan stok, CRS health/semantic | Diimplementasikan; periksa deployment dan smoke API |
| Pilih add-on Hotel/Wisata, validasi katalog, simpan minat dalam rental | Diimplementasikan, dites dengan API mock; integrasi GET mitra perlu diverifikasi terhadap endpoint live |
| Pilih tunai, transfer, atau QRIS saat serah terima | Pilihan metode tercatat; **bukan** pemrosesan uang online |
| Staf menandai lunas setelah dana diterima | Diimplementasikan sebagai verifikasi manual yang diotorisasi |
| Cek rental dengan kode booking + nomor HP | Diimplementasikan setelah PR dan deployment ini hijau; tidak memberikan akses perubahan |
| Cek harga dan kuota hotel/wisata untuk add-on | **Belum diimplementasikan** sebagai booking lintas mitra |
| Pencatatan booking Hotel/Wisata di penyedia melalui parentRef/idempotency | **Belum diimplementasikan; documented-only** |
| Itinerary mengorkestrasi saga/rollback tiga provider | Ikuti bukti deployment aplikasi Itinerary; tidak diklaim diimplementasikan oleh JogjaTrans |

## Checklist sinkronisasi empat repository

1. **JogjaTrans**: publikasikan `crs-vocabulary.json` v0.1.1 melalui `GET /api/v1/semantic`; tes versi, scope TR-/RT- serta fungsi normalisasi.
2. **JogjaStay**: simpan salinan teridentifikasi versi 0.1.1 atau impor dari sumber otoritatif; **jangan menimpa** kamus khusus Hotel–Wisata `ontology/semantic-vocabulary.json` v1.0.0 yang memiliki ruang lingkup berbeda. Adaptasi payment rental hanya pada mapping lintas layanan bila dipakai.
3. **Wisata**: salin versi otoritatif atau rujuk endpoint semantic; pertahankan status PENDING/PAID/REFUNDED/EXPIRED milik Wisata, jangan ubah status booking mereka berdasarkan payment rental.
4. **Itinerary**: saat membaca response JogjaTrans, bedakan `entityType=transport_trip` dan `vehicle_rental`. Jangan menerapkan `transport["*"]` kepada rental. Status reservasi dan pembayaran harus diperiksa terpisah. Jika adapter tidak mengenali payment baru, gunakan fallback yang tidak mengubah lifecycle booking.

## Uji regresi wajib sebelum menganggap pekerjaan selesai
- `npm run test:frontend`, `npm run test:contract`.
- `cargo check --target wasm32-unknown-unknown` dan `worker-build --release`.
- GitHub Actions Playwright: add-on (pilih, simpan, salin kode), Dashboard Staf (kosong/terisi), Cek Booking (RT dengan HP, TR legacy).
- Migrasi D1 additive, tanpa penghapusan booking sebelumnya; kemudian deploy Cloudflare.
- Baca `/api/v1/semantic` dari live dan cocokkan versi dengan file repo; smoke CRS serta read-only lookup palsu harus lolos.
- Jangan menguji dengan membuat booking atau mengubah status pembayaran pengguna asli tanpa kebutuhan yang jelas.

**Penting:** perubahan kamus pada repository lain harus diaudit terpisah sebelum dinyatakan tersinkronisasi. File versi saja bukan bukti interoperabilitas perilaku.
