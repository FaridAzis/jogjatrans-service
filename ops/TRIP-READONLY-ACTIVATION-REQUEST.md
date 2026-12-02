# JogjaTrip GET-only configuration activation request — 2 December 2026

Provider operator received three distinct, correctly formatted SHA-256 fingerprints from JogjaTrip. The user authorized staging-only configuration with 24-hour expiry. Raw tokens remain with JogjaTrip. Do not include fingerprints in this repository.

This marker triggers the existing protected configuration workflow for the already reviewed and deployed GET-only candidates from run 46810490916. The owner must populate the three `TRIP_STAY_SHA256`, `TRIP_TRANS_SHA256`, `TRIP_WISATA_SHA256` environment variables in `interop-staging` before approving the protected job. Missing or invalid variables must fail closed. No transaction, sync or canonical flag activation; no production changes; no merge of candidate PRs. Do not deploy newer independent Work candidates as part of this fingerprint-only request. Record exact proof before notifying JogjaTrip.
