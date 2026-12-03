"""Start exact Wisata app on loopback for internal catalog integration."""
import ipaddress
import os
import socket

assert os.environ.get("PM030_CATALOG_LOCAL") == "true"
assert not any(os.getenv(key) for key in ("TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "VERCEL"))
assert os.path.basename(os.environ["DB_PATH"]) == "wisata-catalog.sqlite"
original_connect = socket.socket.connect
original_connect_ex = socket.socket.connect_ex
original_getaddrinfo = socket.getaddrinfo


def check_local(address):
    if not isinstance(address, tuple) or len(address) < 2:
        raise OSError("Non-Internet sockets disabled")
    if not ipaddress.ip_address(address[0]).is_loopback or address[1] not in (8790, 8792):
        raise OSError("Outbound target outside disposable catalog")


def connect(self, address):
    check_local(address)
    return original_connect(self, address)


def connect_ex(self, address):
    check_local(address)
    return original_connect_ex(self, address)


def getaddrinfo(host, port, *args, **kwargs):
    if host != '127.0.0.1' or port != 8791:
        check_local((host, port))
    return original_getaddrinfo(host, port, *args, **kwargs)


socket.socket.connect = connect
socket.socket.connect_ex = connect_ex
socket.getaddrinfo = getaddrinfo

import app as wisata
import booking_events

booking_events._ORIGINS["staging"] = {"hotel": "http://127.0.0.1:8790", "transport": "http://127.0.0.1:8792"}
with wisata.app.app_context():
    db = wisata.db()
    db.execute("DELETE FROM catalog_event_outbox")
    for fixture in (66, 67, 68):
        db.execute(
            """INSERT OR REPLACE INTO destinations
            (id,region,name,description,price_label,price,price_max,price_weekend,daily_quota)
            VALUES(?,'kabupaten-sleman',?,'Synthetic local fixture','Simulated',10000,10000,10000,1)""",
            (fixture, f"PM030 local catalog {fixture}"),
        )
    db.commit()

wisata.app.run(host="127.0.0.1", port=8791, use_reloader=False, threaded=True)
