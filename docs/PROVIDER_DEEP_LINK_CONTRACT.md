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
`https://wisata-jogja-ten.vercel.app/?destinationId=101&visitDate=YYYY-MM-DD&region=Sleman#/wisata/101`

- `destinationId` diperoleh dari ID destinasi API Wisata; bukan kode booking/tiket.
- `visitDate` default **tanggal mulai rental**, dapat diubah pengguna di aplikasi Wisata.
- Router Wisata pada `public/index.html` (repo `ANDI-BACHDAR-DD/Jogja_wista`) mengenali `#/wisata/{id}` dan memuat detail via API. Fragmen tersebut wajib dikirim. Parameter `visitDate` tetap dikirim, tetapi aplikasi Wisata saat ini belum membacanya; tim Wisata perlu mengisi kalender berdasarkan tanggal yang valid dan tersedia.
- Jika ID atau tanggal tidak valid, tampilkan pilihan ulang, jangan otomatis membuat booking.
- **Status verifikasi**: rute detail didukung oleh source Wisata; pengujian browser produksi pada penerima dan pengisian otomatis tanggal tetap diperlukan. Jangan klaim pemesanan otomatis.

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

## Verifikasi pengguna — 24 November 2026

Setelah deployment JogjaStay versi `eb0b52df-fa8f-43d2-90b4-b35ace7f263c` dan perubahan rute JogjaTrans, pengembang melaporkan bahwa kedua tautan membuka hotel dan destinasi yang dipilih pada browser produksi. Ini bukti manual dari pengembang, bukan pengganti pengujian otomatis end-to-end seluruh penyedia. Pengisian otomatis tanggal Wisata belum terverifikasi.

## JogjaTrip — navigasi bundling dan kesiapan I5

Tombol Paket Bundling membuka `https://jogjatrip-itinerary.azzahraghania110.workers.dev/` dan pengguna memilih paket di aplikasi tujuan. URL tidak membawa ID booking RT-, token, kontak tamu atau harga. Pengujian browser pada PR #12 memeriksa navigasi ini.

Kontrak pengirim I5 pada branch revisi: `from=jogjatrans&vehicleId=<id>&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD&withDriver=false` sebagai konteks publik calon pilihan, bukan reservasi yang sudah ada. Tautan konfirmasi rental mengirim konteks tersebut; menu navigasi umum tetap membuka beranda tanpa konteks. JogjaTrip harus mengimplementasikan dan menguji penerima I5; jangan menjanjikan prefill sebelum uji penerima lulus. Checkout di tujuan memeriksa harga/stok ulang dan memerlukan persetujuan pengguna. Jangan mengimpor atau menduplikasi booking lama secara otomatis.
