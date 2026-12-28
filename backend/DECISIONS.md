# Phase 1 decisions • 28 December 2026

## Runtime and trust

- Use Python 3.11, the pinned Django 5.2 LTS stack, PostgreSQL and Django's database sessions. The same application serves the API, read-only operations admin and collected static assets. The frontend build is undecided.
- Django User is internal. A Profile provides a public UUID and synthetic alias. Login requires an active, configured, seeded non-staff student with demo mode enabled. A student can perform either role. The seeder refuses to adopt existing unrelated accounts or change passwords.
- Bootstrap CSRF through the session endpoint. Enforce it on anonymous and authenticated POSTs, rotate on login and logout, and revoke sessions on logout. The same-user login case explicitly cycles the session key. The admin and student API share a cookie jar, so use separate browser profiles for staff.
- PostgreSQL row locks serialize rolling five-attempt login windows per immediate peer address and normalized username. The stored identifiers are scoped keyed digests. Attempt times older than 60 seconds stop counting. Arbitrary forwarded addresses are ignored. A shared proxy can share the IP budget. Confirm trusted client-address handling before a larger trial and plan cleanup of dormant window rows.
- API responses are no-store with UTC timestamps. Local Swagger assets come from the pinned sidecar. Both documentation routes are absent when debug is off. Only enable forwarded HTTPS behind a trusted edge. Behind that proxy a direct health probe reaches PostgreSQL even over HTTP.

## Integrity boundary

|Enforced in PostgreSQL by `core.0001_initial`|Enforce in Phase 2 transactions|
|---|---|
|User–profile one-to-one, unique location names, protected record links, UUID domain keys|Eligible actors, enabled locations, same location across records, no self-assignment|
|Run enums, end timestamps, positive lifetime, capacity 1–5, one OPEN or LOCKED run per runner|Duration choices, unresolved prior assignments, expiry reconciliation and capacity while holding row locks|
|Quest enums, synthetic label format, permission and prepaid flags, valid lifetime, unique live requester and live label|Server-set deadlines, permission recheck at collection and applicable dispute rules|
|HELD requires a run and bounded deadline. ACCEPTED, COLLECTED and COMPLETED retain run linkage. Other states clear links.|Hold cutoff at run expiry, active assignment existence and run equality, valid transitions and release exactly once|
|One active assignment per quest, collection before completion, release reason and timestamp together, no ordinary release after collection|Order Run → Quest → Assignment locks, recheck deadlines, persist events, notices and replay outcomes together|

## Read semantics and deferred work

`GET /locations` returns up to 100 newest enabled locations. Counts are global per location, including the caller's run. `openRuns` counts unexpired OPEN runs with capacity remaining. `openSlots` sums those free slots. A valid HELD quest consumes one until a deadline, ACCEPTED and COLLECTED consume one regardless of the quest deadline. The two-query read filters stale holds without writing or granting reservations. Future writes must recompute under lock.

Assignment chat reads require current, undisputed membership and exact matching identifiers. Completed and released assignments are invisible. Collected work survives run expiry. Writes fail closed pending replay, transactional authorization and comms persistence. No Skip, Handover, Replay, Report, Event, Message or Notice tables yet. No worker or external deployment has been started.
