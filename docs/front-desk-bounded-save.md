# Front Desk bounded House save — isolated review candidate

No Production SQL, release, producer invocation or operational write was performed.
Base: `abdea255427fa5ebb23a2910327b9d1eb65bfb7d` (released #414).

## Established cause and limits

The existing Front Desk system producer posts/receives the whole operational
House through `houseos_save_shared_document`, despite normally changing a few
case observations. Read-only metadata found 7,523,233 bytes in 187 audit rows;
7,448,890 bytes were retained before/after evidence. Guest cases were 1,020,774
bytes. A genuine trace measured 8,079,694 request bytes and 8,645,949 response
bytes, 6,411.1 ms to headers, 396.8 ms for the body and 6,853.8 ms total.
The correlated provider reported 4,966 ms upstream / 6,129 ms origin time.
These timings do not distinguish locks, SQL execution and provider serialization.
An earlier eight-second timeout accompanied a durable House commit. A timeout is
not proof that a write failed. This candidate does not claim hosted remediation.

## Narrow contract

Only `runFrontDeskAutomation`'s House saves change. Assignment history, generic
House writers, permissions, provider readers, polling and reconciliation policy
stay on their existing paths. The adapter accepts changed `FD-AUTO-*` cases,
system closing tasks and new Front Desk audit rows only. It rejects removals,
reordering, unrelated fields and replacement of old audit rows. All original audit
rows are retained, including beyond the former 250-row producer truncation.

The proposed SQL adds three functions; it replaces no existing function/trigger:

- `houseos_front_desk_house_fingerprint(text,text,uuid,bigint,jsonb)` — private
  validation/fingerprint helper, inaccessible to public/anon/authenticated/service_role.
- `houseos_commit_front_desk_house_delta(text,text,uuid,bigint,jsonb)` — server-only
  producer command, granted only to the existing service role.
- `houseos_read_front_desk_house_receipt(text,text,uuid,bigint,jsonb)` — server-only
  read-only exact-operation receipt lookup, granted only to that same role.

Property and system actor are fixed and verified. Inputs are bounded to 2 MB,
1,000 case changes, 16 closing tasks and 1,000 audit additions. No browser route or
staff permission is added. Existing human attribution is preserved before delta
derivation. SQL independently preserves non-producer fields, human no-show
outcomes and prior follow-up history. Existing case-history guards still apply.

The command acquires the existing House advisory lock, checks its operation
receipt, locks the canonical row and checks the exact revision. It merges only
allowlisted records and issues one UPDATE. The unchanged UPDATE history guards
and shared revision journal run once, rather than both INSERT/UPDATE upsert
branches. House operating date, archive, payments, other records and ordering
remain canonical. A unique immutable-ledger operation receipt is inserted in the
same transaction; failure rolls back the House update and journal too.

Duplicate delivery with the same UUID and fingerprint returns the original
receipt without a second mutation. Reuse with different intent is rejected.
Conflicts return only revision metadata and permit the existing fresh-read CAS
loop. A timed-out write is never automatically resubmitted. One separate,
read-only receipt lookup can confirm its exact committed outcome; otherwise the
original unavailable error propagates. The write's existing eight-second deadline
is unchanged; the separate lookup uses the existing eight-second request limit.
SQLite development retains its existing synchronous CAS; it does not fabricate a
managed operation receipt or substitute for hosted receipt verification.

## Isolated evidence

Native PostgreSQL 17.11, new loopback-only synthetic cluster, unchanged captured
House functions/triggers, 903 cases / 62 protected dispositions, 187 audits,
37 ordered archive entries / 16,587 snapshots. Canonical JSON: 38,237,358 bytes;
archive: 29,788,060; audit: 7,465,180. No real guest/operational records were copied.
Protected synthetic history was established through the existing atomic history
receipt guard, not by disabling it. The disposable cluster was stopped afterward.

Three alternating complete SQL samples (not EXPLAIN ANALYZE on a save function):

| Path | Elapsed ms | Backend CPU ms | State/delta argument bytes | Serialized response bytes |
| --- | --- | --- | --- | --- |
| Existing | 689.9 / 692.3 / 673.7 | 546.875 / 546.875 / 562.5 | 8,449,498 | 8,486,732–8,486,733 |
| Bounded | 365.5 / 385.2 / 367.5 | 328.125 / 312.5 / 296.875 | 1,553 | 379 |

Both calls execute once and force JSON-text response serialization. Backend CPU
is measured on the isolated PostgreSQL backend process. These are complete SQL
contract timings, not hosted network or Production throughput measurements.
**The bounded path still rewrites the full state_json value and runs the original
history guards. Its roughly 373 ms average is retained backend cost, not zero.**
No individual trigger/lock CPU allocation or Production latency reduction is claimed.

A separate actual-adapter synthetic test measured the complete HTTP RPC bodies:
7,468,759 legacy bytes versus 1,077 bounded bytes, retaining all 187 prior audits.
Existing shared-save diagnostics also recognize the new bounded metadata receipt.

Tests cover exact reconstruction/legacy equivalence; all audits beyond 250;
late-checkout closure/follow-up timestamps; closing tasks; denied unrelated fields,
actor/property substitution and public/table access; no-show human outcomes;
CAS conflicts; actual independent native backends; duplicate delivery; lost
response/readback; receipt mismatch; and rollback when receipt insertion fails.
Installation also refuses a missing/inactive canonical history guard or journal.
Final validation: 109 focused/protected checks including the two opt-in native
PostgreSQL checks; application/new-test types and optimized build passed. Full
repository types retain exactly the same 45 diagnostic lines as released #414.
No local full-suite or new hosted CI run was repeated; inherited non-green CI is
not waived or described as green. Integration/exact-head CI belongs to the later
coordinated release gate, after any newly released independent lane work.
The first native harness attempt hit a Windows inherited-pipe hang; only that
disposable cluster was stopped. The corrected harness passed and stops its own
cluster normally. No Production process was involved.

## Proposed installation and recovery — NOT EXECUTED

1. Independently verify live source/database identity, latest release, absence of
   conflicting release, exact reviewed source and SQL SHA256. Normally integrate
   any newly released work and rerun only affected checks before authorization.
2. Read-only verify the original commit, case-history and journal fingerprints
   against the SQL preconditions, enabled history triggers, function ownership,
   service-role-only execution and canonical revision/archive/audit fingerprints.
   Retain the verified READY rollback. Obtain separate exact-source SQL/release
   authorization; this document is not that authorization.
3. Apply the exact additive SQL proposal through the approved SQL route, with its
   normal confirmations. No writer pause, table rewrite, old-function replacement,
   credential change or schedule alteration is needed. If outcome is ambiguous,
   inspect committed catalog state; never resubmit blindly. Record migration
   registration truthfully if installed directly rather than through migrations.
4. Verify definitions/owners/ACL, private helper denial, unchanged old functions,
   triggers, canonical data/revision/history. Do not execute a test Production
   save. New functions remain unused by the old application.
5. Normally merge the exact reviewed candidate and perform one pinned governed
   build/native promotion. Preserve guards, four schedules, protections and
   autoAssignCustomDomains=false. SQL must be verified before the new producer runs.
6. Observe one genuine scheduled cycle. Verify bounded request/response, exact
   operation receipt and revision, health, canonical history and source freshness.
   Preserve UNCONFIRMED on uncertainty. No forced producer, synthetic live case,
   blind write replay, deadline increase or false field-acceptance claim.

If application deployment fails after SQL, leave the additive unused contract and
all ledger records intact; the existing application remains compatible. If the
new producer misbehaves, stop further releases and return the exact condition to
Control. Prefer a reviewed forward correction. Never restore data from an older
snapshot, remove receipts or replace original history guards. An old application
rollback reintroduces full-document writes and its 250-row audit cap: it must not
be used automatically where it could truncate now-retained history. Any restricted
producer/recovery decision needs Control authorization. Dropping/revoking the new
functions is not needed for ordinary application recovery and is not authorized.

Production performance and genuine operator acceptance remain NOT TESTED.
