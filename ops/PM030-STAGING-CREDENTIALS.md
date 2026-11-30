# Staging credential handoff (PM 0.3.0)
Scope: only isolated staging; no production credentials or feature activation. Current candidate deployment proof: [Worker deployment PASS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46413582799) and Wisata deployment dpl_6RDfExX2XyTa1QX6gMq9QzZ2MF2a at 6d8885782750cec136302b8dbc8e17247b55a5f2.

## Secure pairing plan
Each directed booking credential is distinct from event reader and monitor credentials. Preserve existing working legacy identities. Generate any new secret with a cryptographic random generator, store in target platform secret settings only, never commit or log values. Presence does not prove authentication.
| Consumer | Outbound secret | Provider-side identity |
|---|---|---|
| Stay | TRANSPORT_PARTNER_TOKEN | Trans INTEROP_PARTNER_HOTEL_TOKEN |
| Stay | WISATA_PARTNER_TOKEN | Wisata PARTNER_KEYS hotel entry |
| Trans | HOTEL_INTEROP_TOKEN | Stay dedicated api_clients transport identity (hash only) |
| Trans | WISATA_INTEROP_TOKEN | Wisata PARTNER_KEYS transport entry |
| Wisata | ADDON_HOTEL_TOKEN | Stay dedicated api_clients wisata identity (hash only) |
| Wisata | ADDON_TRANSPORT_TOKEN | Trans INTEROP_PARTNER_WISATA_TOKEN |
| Trip | HOTEL_PARTNER_TOKEN | Stay dedicated api_clients itinerary identity (hash only) |
| Trip | TRANSPORT_PARTNER_TOKEN | Trans INTEROP_PARTNER_ITINERARY_TOKEN |
| Trip | WISATA_PARTNER_TOKEN | Wisata PARTNER_KEYS itinerary entry |

Wisata ADDON_HOTEL_URL and ADDON_TRANSPORT_URL are configured to exact staging peers; ADDON_ENABLED remains false. Do not replace an existing PARTNER_KEYS map without preserving independently approved existing identities; the operator manages it securely. Do not read secrets back to the assistant. Coordinate Trip secret installation with the Trip operator. Event-reader pairs use separate BOOKING_EVENT_FEED_KEYS / BOOKING_EVENT_<PEER>_TOKEN; validate names against each implementation and provision only for approved scope. No PM release gate is satisfied by credential presence alone.

## Gate order
1. Verify exact active SHA annotations, isolated D1/Turso, public ingress and flags OFF.
2. Verify existing credential pairing with authenticated GET; create missing pairs securely under protected staging review.
3. Confirm policy for Transport INTEROP_CANCEL_REFUND_PERCENT (explicit integer 0–100; no fixture value assumed) and exact synthetic resource/date/quantity and fault mechanism.
4. Enable only reviewed provider capabilities in isolated staging; final/legacy checker, race and event tests. Use separate dedicated fixture identities. All production gates remain closed.
5. Enable reader and checkout staging gates as prerequisites pass; Trip 7.4/7.5 operator coordination; acceptance matrix 27 with actual evidence. No local fixture is acceptance.
