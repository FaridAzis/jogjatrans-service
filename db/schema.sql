-- JogjaTrans database independen, tidak menyentuh data JogjaStay.
-- Idempotent: aman dijalankan ulang, tidak menghapus data pemesanan.
CREATE TABLE IF NOT EXISTS bookings (
    booking_id TEXT PRIMARY KEY,
    access_token TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    request_fingerprint TEXT NOT NULL,
    option_id TEXT NOT NULL CHECK(option_id IN ('SHUTTLE','CAR','VAN')),
    origin TEXT NOT NULL,
    destination TEXT NOT NULL,
    travel_date TEXT NOT NULL,
    passengers INTEGER NOT NULL CHECK(passengers BETWEEN 1 AND 8),
    customer_name TEXT NOT NULL,
    total_price INTEGER NOT NULL CHECK(total_price >= 0),
    status TEXT NOT NULL DEFAULT 'recorded',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transport_inventory
ON bookings(option_id, origin, destination, travel_date, status);

-- Rental bookings menggunakan tabel tersendiri agar data itinerary lama tetap utuh.
CREATE TABLE IF NOT EXISTS rental_bookings (
    booking_id TEXT PRIMARY KEY,
    access_token TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    request_fingerprint TEXT NOT NULL,
    vehicle_id TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    with_driver INTEGER NOT NULL CHECK(with_driver IN (0,1)),
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    rental_days INTEGER NOT NULL CHECK(rental_days BETWEEN 1 AND 30),
    total_price INTEGER NOT NULL CHECK(total_price>=0),
    status TEXT NOT NULL DEFAULT 'recorded',
    created_at TEXT NOT NULL,
    CHECK(end_date>=start_date)
);
CREATE INDEX IF NOT EXISTS idx_rental_inventory
ON rental_bookings(vehicle_id, status, start_date, end_date);

-- Add-on berikut hanyalah MINAT terhadap layanan mitra, bukan booking Hotel/Wisata.
-- Pilihan pembayaran dilakukan pada saat penyerahan kendaraan. Status paid
-- hanya dapat dicatat staf setelah memeriksa penerimaan dana secara nyata.
-- Tabel tambahan menjaga data reservasi lama aman tanpa ALTER TABLE.
CREATE TABLE IF NOT EXISTS rental_booking_options (
    booking_id TEXT PRIMARY KEY REFERENCES rental_bookings(booking_id),
    payment_method TEXT NOT NULL DEFAULT 'cash_on_pickup'
       CHECK(payment_method IN ('cash_on_pickup','transfer_on_pickup','qris_on_pickup')),
    payment_status TEXT NOT NULL DEFAULT 'unpaid'
       CHECK(payment_status IN ('unpaid','paid')),
    paid_at TEXT,
    paid_by TEXT,
    addon_region TEXT,
    addon_hotel_id TEXT,
    addon_hotel_name TEXT,
    addon_wisata TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
);

-- Batasi percobaan cek booking dengan nomor HP, tanpa menyimpan nomor HP/IP mentah.
-- Tidak memodifikasi reservasi lama. Key SHA-256 hanya digunakan per jendela 10 menit.
CREATE TABLE IF NOT EXISTS rental_lookup_limits (
    request_key TEXT NOT NULL,
    window_id INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 1 CHECK(attempts > 0),
    PRIMARY KEY (request_key, window_id)
);

-- Index untuk pembersihan counter lookup yang sudah kedaluwarsa.
CREATE INDEX IF NOT EXISTS idx_rental_lookup_window ON rental_lookup_limits(window_id);

-- Override jumlah stok dapat diubah staf; reservasi historis tetap terpisah.
CREATE TABLE IF NOT EXISTS rental_stock_overrides (
    vehicle_id TEXT PRIMARY KEY,
    stock INTEGER NOT NULL CHECK(stock BETWEEN 0 AND 999),
    updated_at TEXT NOT NULL
);

-- Sesi staff; tidak menyimpan kata sandi maupun token mentah.
CREATE TABLE IF NOT EXISTS staff_sessions (
    session_hash TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    expires_at_ms INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_staff_expiry ON staff_sessions(expires_at_ms);
