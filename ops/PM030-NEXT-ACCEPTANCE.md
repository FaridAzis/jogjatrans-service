# Next acceptance phase (prepared, not executed)

- Run 46439711348 must succeed and its artifact must demonstrate QA restoration before any new transaction test.
- Draft `pm030-stay-hold-release.mjs`: requires protected owner-approved workflow, exact isolated Stay version, fresh credentials and availability; asserts hold, replay, conflict, ownership, stock release, scrubbed fixture and no booking/payment rows. Does not call confirm or cancel. This is supplementary evidence, not a substitute for the pinned canonical checker.
- The script is not wired to a workflow yet. Review it, syntax-check, and verify the prerequisite artifact before enabling. Never launch overlapping staging jobs.
- Trans refund policy and Trip operator credentials remain unresolved. Paid tests, full acceptance, production activation remain pending.
