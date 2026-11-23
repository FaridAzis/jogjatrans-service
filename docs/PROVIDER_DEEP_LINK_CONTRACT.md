# Kontrak tautan add-on JogjaTrans → penyedia (v1)

Tanggal kesepakatan: 23 November 2026.

## Tujuan dan batas transaksi
Setelah rental berhasil, pengguna boleh memilih **satu Hotel** dan **hingga tiga destinasi Wisata**. Tombol lanjut dari daftar pilihan membawa ID objek dan tanggal melalui URL HTTPS ke aplikasi penyedia masing-masing, **tanpa membuat reservasi mitra**. Menambah dan menyimpan add-on di JogjaTrans tetap hanya mencatat *minat* di tabel `rental_booking_options`.

## Hotel — penerima dapat dijalankan oleh JogjaStay
`https://jogjastay-hotel-service.jogjawisata.workers.dev/?hotelId=H-...&checkIn=YYYY-MM-DD&checkOut=YYYY-MM-DD&region=Sleman`

- `hotelId` berasal dari katalog API JogjaStay, bukan dibuat sendiri oleh JogjaTrans.
- `checkIn` adalah tanggal mulai rental.
- Karena hari terakhir rental **inklusif**, `checkOut` dihitung **satu hari setelah tanggal akhir rental**; dapat disesuaikan pelanggan di JogjaStay.
- `region` hanya petunjuk wilayah; JogjaStay memvalidasi `hotelId` dari katalog mereka, bukan mempercayai nama hotel yang dikirim.
- Penerimaan parameter dikerjakan di **PR #1** `FaridAzis/jogjastay-hotel-service`; layanan publik tidak dianggap mendukung sebelum PR di-merge dan deployment JogjaStay terverifikasi.
- Setelah dibuka, JogjaStay menampilkan kamar dan harga/ketersediaan berdasarkan tanggal; tidak memesan atau membayar otomatis.

## Wisata — kontrak untuk tim pemilik aplikasi
`https://wisata-jogja-ten.vercel.app/?destinationId=101&visitDate=YYYY-MM-DD&region=Sleman`

- `destinationId` diperoleh dari ID destinasi API Wisata; bukan kode booking/tiket.
- `visitDate` default **tanggal mulai rental**, dapat diubah pengguna di aplikasi Wisata.
- Untuk benar-benar mencapai halaman tiket pilihan, **tim Wisata harus mendukung inbound deep link ini**: baca parameter, validasi ID ke katalog asli, buka detail/tiket destinasi tersebut, isi tanggal, dan minta pengguna memilih jumlah tiket. Validasi harga/kuota baru dilakukan di penyedia.
- Jika ID atau tanggal tidak valid, tampilkan pilihan ulang, jangan otomatis membuat booking.
- **Status verifikasi**: URL pengirim telah dibuat, tetapi belum ada bukti versi publik Wisata memproses parameter tersebut. Karena itu alur Wisata tidak boleh dilaporkan sebagai deep link end-to-end yang sudah lulus sampai tes browser pada aplikasi Wisata berhasil.

## Privasi dan kompatibilitas
- URL **hanya** berisi public resource ID, tanggal dan wilayah; jangan sertakan nomor HP, nama, `bookingId` rental, `accessToken`, idempotency key, atau informasi pembayaran.
- Setiap link membuka mitra dalam tab baru dengan `rel="noopener noreferrer"`.
- Satu pelanggan dapat membuka beberapa link Wisata; masing-masing membawa ID yang berbeda.
- Tidak ada POST ke API Hotel atau Wisata dari JogjaTrans untuk tombol lanjut; transaksi dan pembayaran selalu pada layanan penyedia yang dipilih.
- Tombol **Simpan add-on** di JogjaTrans dan **Lanjut ke penyedia** berbeda fungsi.
- Penanganan saga, `parentRef`, stok/kuota, dan pencatatan booking mitra masih di luar lingkup fitur ini.

## Pengujian regresi
- Chromium JogjaTrans: pilih Hotel/Wisata, periksa link `hotelId` / `destinationId` dan tanggal, pastikan tidak ada informasi pribadi dalam URL, simpan minat dengan API tiruan.
- Chromium JogjaStay: buka link inbound, cek hotel, tanggal, dan kamar benar, serta tidak ada pembuatan booking otomatis.
- Wisata: lakukan tes penerimaan deep link di aplikasinya setelah tim Wisata menerapkan kontrak. Jangan menyamakan URL berparameter dengan penerima yang berfungsi.
