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

import re
import time
from datetime import datetime
from flask import jsonify, request
import addons
import basket_checkout

fault = {'hold': None, 'booking': None, 'available': False}
real_call = addons._call
control_token = os.environ['PM030_LOCAL_E6_CONTROL']

def scoped_call(provider, method, path, key=None, body=None, query=None):
    if provider == 'hotel' and fault['hold'] and method == 'GET' and path == fault['hold'] and not fault['available']:
        raise addons.Unknown('Disposable isolated peer outage')
    result = real_call(provider, method, path, key=key, body=body, query=query)
    if provider == 'hotel' and method == 'POST' and path.endswith('/confirm') and fault['hold'] is None:
        m = re.fullmatch(r'/api/v1/bookings/(WJ-[A-Z0-9]{8})/checkout', request.path)
        if m and body and body['payment']['reference'] == 'PAY-WIS-' + m[1]:
            owner = wisata.db().execute("SELECT name,email,destination_id FROM bookings WHERE code=?", (m[1],)).fetchone()
            if (owner and owner['name'] == 'PM030-WIS-E6-6021' and owner['email'] == 'pm030-wis-e6-6021@example.test' and owner['destination_id'] == 66):
                assert result['reservationState'] == 'reserved' and result['paymentState'] == 'paid'
                fault['booking'], fault['hold'] = m[1], path.removesuffix('/confirm')
                raise addons.Unknown('One real confirmation response lost in disposable harness')
    return result

addons._call = scoped_call

def recovery_row(code):
    assert request.remote_addr == '127.0.0.1' and request.headers.get('X-Local-Control') == control_token
    assert code == fault['booking']
    db = wisata.db()
    row = db.execute('SELECT state,attempts,deadline_ms AS deadlineMs FROM basket_recovery WHERE booking_code=?',(code,)).fetchone()
    return db,dict(row)

@wisata.app.get('/_local_e6/recovery/<code>')
def snapshot(code):
    _, row = recovery_row(code)
    return jsonify(row)

@wisata.app.post('/_local_e6/recovery/<code>')
def run_due(code):
    db, row = recovery_row(code)
    assert row['state']=='pending'
    assert db.execute("SELECT COUNT(*) n FROM basket_recovery WHERE state='pending'").fetchone()['n']==1
    fault['available']=row['attempts']>0
    db.execute('UPDATE basket_recovery SET next_attempt_ms=? WHERE booking_code=?',(int(time.time()*1000)-1,code))
    db.commit()
    result=basket_checkout.scheduled_recovery(db,lambda:datetime.now().isoformat(timespec='seconds'))
    assert result=={'status':'ok','processed':1}
    return jsonify(result)

wisata.app.run(host='127.0.0.1',port=8791,use_reloader=False,threaded=True)
