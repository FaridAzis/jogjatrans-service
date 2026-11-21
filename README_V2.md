# JogjaTrans V2 — Desain Jogja, katalog lengkap, login staf

## Prinsip teknis

- **Backend transport tetap Rust**, framework `worker-rs`, Cloudflare Workers.
- **Database tetap Cloudflare D1** yang terpisah dari database JogjaStay.
- Antarmuka menggunakan **HTML/CSS/JavaScript murni** (hanya frontend, bukan backend).
- Tidak menggunakan Python. Tidak memerlukan membangun proyek baru.
- `bookings` dan `rental_bookings` yang lama **tidak dihapus atau direset**. ID kendaraan lama dipertahankan.
- `GET /api/v1/transport/*`, `/api/v1/integrations/hotels`, dan `/api/v1/integrations/wisata` tidak diubah.

## Tampilan & fungsi

- Halaman: `/`, `/motor`, `/mobil`, `/kendaraan?id=...`, `/reservasi?vehicle=...`, `/cek-booking`, `/layanan`, `/login`, `/staff`.
- UI terdahulu tetap tersedia di `/versi-lama`.
- Katalog berisi 100 model: 30 motor (matic/maxi/retro) dan 70 mobil (city car/hatchback/sedan/MPV/SUV/premium/van), 10 model tiap kategori. **Tidak ada motor sport.**
- Warna: sogan, terracotta, krem, emas. Halaman navigasi sungguhan, filter model/merek/harga, urutan, paginasi, detail, reservasi, cek kode booking.
- Foto **asli kendaraan** diambil ketika tersedia dari **Wikimedia Commons**, dengan nama model cocok dan informasi atribusi/lisensi pada tiap foto. Foto yang tidak dapat diverifikasi tidak diganti diam-diam dengan kendaraan lain; tampilan menggunakan nama model sebagai fallback. Ketersediaan foto bergantung pada API Wikimedia dan koneksi browser.
- Tidak ada pembayaran online. Data katalog/stok merupakan contoh; jangan menyatakan inventaris sungguhan tanpa penyedia dan foto armada aktual.

## Instalasi melalui VS Code

1. Unduh ZIP redesign, ekstrak folder `jogjatrans-redesign-v2` ke Downloads.
2. Di terminal VS Code, jalankan:

   ```bash
   cd ~/Downloads/jogjatrans-service
   node ~/Downloads/jogjatrans-redesign-v2/tools/apply.mjs
   npm run test:frontend
   npm run test:contract
   git diff --check
   git status
   ```

3. Review perubahan di VS Code. Jika semua tes lulus:

   ```bash
   git add -A
   git commit -m "feat: redesign JogjaTrans with Jogja-inspired multipage rental UI"
   git push origin main
   ```

4. GitHub Actions otomatis menjalankan build Rust, migrasi schema D1 **tanpa penghapusan**, dan deploy jika berhasil. URL tetap `https://jogjatrans-service.jogjawisata.workers.dev`.

## Mengubah katalog berikutnya

- Edit `web/catalog.json` lewat VS Code.
- Jalankan `npm run catalog:sync` untuk menyinkronkan konstanta Rust, lalu tes/push.
- File `web/catalog.json` **bukan sumber backend runtime**; backend menggunakan daftar yang disinkronkan di `src/lib.rs` agar aplikasi tetap ringan.

## Login staf (fitur nyata, bukan form palsu)

Endpoint: `POST /api/v1/staff/login`, `GET /api/v1/staff/summary`, `POST /api/v1/staff/logout`.

- Username awal ditetapkan **`admin`**. **Tidak ada password default dalam kode.**
- Login dinonaktifkan dengan respons `503` sampai secret Cloudflare `JOGJATRANS_STAFF_PASSWORD` diatur sendiri (minimal 12 karakter acak, disarankan panjang dan unik).
- Atur satu kali melalui Cloudflare Dashboard → Workers & Pages → **jogjatrans-service** → Settings → Variables and Secrets → Add Secret, nama `JOGJATRANS_STAFF_PASSWORD`. Jangan pernah menyimpan nilai password pada repo, pesan chat, atau tangkapan layar.
- Session token acak diberikan dalam cookie `HttpOnly; Secure; SameSite=Strict`, disimpan **sebagai hash SHA-256** di D1 dengan masa aktif delapan jam. Dashboard hanya-baca menampilkan ringkasan dan booking terbaru. Tidak ada pengelolaan password pengguna/operasional multi-staf. Sebelum digunakan sebagai platform komersial, perlu rate limiting, audit keamanan, manajemen peran, autentikasi lebih kuat (misalnya Cloudflare Access), aturan privasi dan retensi data.

## Pengujian pascadeploy

- `GET /health` mengembalikan `backend: Rust`.
- `GET /api/v1/rentals/vehicles?type=mobil&category=mpv&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD&withDriver=false` mengembalikan 10 model.
- Buka `/mobil`, `/motor`, `/kendaraan?id=AVANZA`, `/cek-booking`.
- Uji reservasi rental di lingkungan tes sebelum produksi (tes POST mengisi D1 nyata bila dijalankan pada URL produksi).
- Periksa koneksi dua API partner di `/layanan`.

**Catatan:** Tes Node dan inspeksi statis bukan bukti bahwa Rust berhasil build atau fitur login berjalan di produksi. GitHub Actions dan smoke test runtime harus dicek sesudah push.
