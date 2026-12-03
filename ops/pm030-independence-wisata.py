"""Exercise direct Wisata checkout without the network using a disposable database."""
import json
import os
import socket
from datetime import date, timedelta
from secrets import token_hex

assert os.environ.get("PM030_DISPOSABLE_INDEPENDENCE") == "true"
assert not any(os.getenv(key) for key in ("TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "VERCEL"))
assert os.path.basename(os.environ["DB_PATH"]) == "wisata-independence.sqlite"


def no_network(*args, **kwargs):
    raise OSError("Network disabled during disposable independence test")


# Flask's in-process HTTP client requires no external socket connection.
socket.socket.connect = no_network
socket.socket.connect_ex = no_network
socket.getaddrinfo = no_network

import app as wisata

client = wisata.app.test_client()
visit = (date.today() + timedelta(days=30)).isoformat()
target = 66
with wisata.app.app_context():
    db = wisata.db()
    db.execute(
        """INSERT OR REPLACE INTO destinations
        (id, region, name, description, price_label, price, price_max, price_weekend, daily_quota)
        VALUES(?, 'kabupaten-sleman', 'PM030 Local Independence', 'Synthetic local fixture', 'Simulated', 10000, 10000, 10000, 1)""",
        (target,),
    )
    db.commit()

email = f"pm030-wis-independence-{token_hex(4)}@example.test"
register = client.post("/api/v1/auth/register", json={
    "name": "PM030 Wisata Independence", "email": email, "password": token_hex(32)
})
assert register.status_code == 201
auth = {"Authorization": "Bearer " + register.json["token"]}
stock = f"/api/v1/destinations/{target}/availability?date={visit}&qty=1"
assert client.get(stock).json["remaining"] == 1
created = client.post("/api/v1/bookings", headers=auth, json={"destination_id": target, "visit_date": visit, "qty": 1})
assert created.status_code == 201
code = created.json["code"]
total = created.json["total"]
path = "/api/v1/bookings/" + code
assert created.json["status"] == "PENDING"
assert client.get(stock).json["remaining"] == 0
paid = client.post(path + "/pay", headers=auth, json={"method": "qris"})
assert paid.status_code == 200 and paid.json["status"] == "PAID"
assert client.post(path + "/pay", headers=auth, json={"method": "qris"}).status_code == 409
owned = client.get(path, headers=auth)
assert owned.status_code == 200 and owned.json["total"] == total and owned.json["paid_at"]
refunded = client.post(path + "/refund", headers=auth, json={"reason": "Disposable independence"})
assert refunded.status_code == 200 and refunded.json["refund_amount"] == total
assert client.get(stock).json["remaining"] == 1
print(json.dumps({"provider": "WIS", "case": "I3", "result": "PASS_DISPOSABLE_DIRECT_INDEPENDENCE",
                  "bookingId": code, "total": total, "payment": "simulated_paid_then_refunded",
                  "stockRestored": True, "network": "denied"}))
