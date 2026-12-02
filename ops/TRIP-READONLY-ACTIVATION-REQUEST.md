# JogjaTrip GET-only configuration activation request — 2 December 2026

Provider operator received three distinct, correctly formatted SHA-256 fingerprints from JogjaTrip. The user authorized staging-only configuration with 24-hour expiry. Raw tokens remain with JogjaTrip. Do not include fingerprints in this repository.

This marker supersedes run 46817123940, whose GitHub Actions variable context can print unmasked digest values in a public job log. Leave that run unapproved. The owner must populate `TRIP_STAY_SHA256`, `TRIP_TRANS_SHA256`, and `TRIP_WISATA_SHA256` as Environment secrets in `interop-staging` before approving this revision. Missing or invalid digests fail closed.

Use the reviewed GET-only package from 46810490916 with a 24-hour expiry and preserve all transaction, sync and canonical flags. Keep the UI/security candidates separate. Record the approved staging configuration evidence before notifying JogjaTrip.
