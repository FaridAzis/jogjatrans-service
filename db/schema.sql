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
