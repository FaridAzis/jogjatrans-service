# Canonical closure recovery — 3 December 2026

GET-only succeeded on provider run 47094956393 and JogjaTrip run 47105451262. The provider's closure failed for Stay and Trans; Wisata restoration succeeded. Source artifact 15730246571 is retained unmodified. The E1 gate correctly blocked before transactions.

Recovery is restricted to the two exact previously verified closed Worker versions, with current-version checks, no force, no secret writes, no booking or database writes, and read-only checks of Wisata. The existing approved rollout artifact 15686614588 supplies transaction and journal baselines. Any unknown version, mismatched flags, binding, journal or counts, or rollback refusal stops the corresponding recovery and reports a redacted diagnostic. The source run remains failed; only a new recovery PASS and all three HTTP 401 denial proofs can authorize adapting the E1 gate. Do not rerun the expired window or bypass protected review. Production and I6 NO-GO.
