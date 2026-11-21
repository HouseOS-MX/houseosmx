# Event checklist atomic action contract — review only

Not installed. Production installation and application release need separate Control approval.

The current release reads and retransmits the whole Tools document for each action. Overlapping independent actions can repeat that work after global-revision conflicts. These two additive, server-only functions read one occurrence and commit one existing action in the current locked document. No table, JSON format, permission policy, history, provider, polling, worker limit or client feedback changes.

The application still authenticates each request and independently confirms every save through a fresh GET. The projection's same-snapshot user/access version is checked again at commit. Explicit context changes cause fresh authorization and reread; changed actions, unavailable storage and ambiguous writes never trigger automatic replay. Independent actions merge into the current plan under the same Tools locking order. Existing generic writers retain their global-revision CAS.

Server attribution reuses the existing implementation on one plan. SQL verifies the canonical actor, immutable business fields, retained provenance and allowed author snapshots, then merges only the action and updated plan/root provenance. The existing revision journal trigger records the durable global revision. Original observation timestamps remain unless the observation changes. No-op and legacy attribution must match the existing writer.

## Installation and release sequence

1. Revalidate the current release, exact candidate and approved SQL SHA256. Obtain explicit approval for this SQL and its two new service-role EXECUTE grants.
2. Apply `event_checklist_atomic.sql` once through the approved migration route. Its transaction rejects existing names, changed legacy RPC fingerprints, missing service privileges or drift in the four reviewed preservation/journal triggers. It does not replace those functions or alter table/RLS grants.
3. If the result is ambiguous, inspect committed state; do not resubmit. Independently verify both new definitions, owner/security-invoker/search path and server-only EXECUTE, unchanged old definitions/table RLS/triggers, and migration-history registration as actually returned by the chosen route. Do not invent a history entry.
4. Only after Control accepts database verification, normally merge the tested application candidate and create one pinned Production build/native promotion. Preserve rollback, all existing disabled guards, four schedules and deployment protection; restore `autoAssignCustomDomains=false`.
5. Read-only health/access checks are safe. Genuine save speed and persistence acceptance require normal authorized staff use, not synthetic Production checklist writes.

## Compatibility and recovery

The two new functions are additive. Rolling the application back to #483 uses its unchanged existing RPCs and the same current canonical JSON/revision. Keep the new functions installed but unused if paused or rolled back. Do not restore an older Tools document, remove audit rows or reverse legitimate action updates. Any later function removal requires separate approval after all callers drain.

Real isolated evidence uses PostgreSQL 17.11/PostgREST 14.5, the observed Production 17.6 legacy function definitions, named-table RLS/privileges and all four actual preservation/journal triggers. It is synthetic compatibility evidence, not hosted Production recoverability or operator/device acceptance. No Production data or credentials are copied.

## Reproduce the isolated contract checks

Set `HOUSEOS_TEST_PG_BIN` to an existing PostgreSQL 17 binary directory and `HOUSEOS_TEST_POSTGREST` to an existing PostgREST 14 executable, then run `node scripts/test-event-checklist-postgres.cjs`. The runner refuses busy loopback ports, creates a new disposable cluster, loads the reviewed schema-only baseline fixture, applies the proposal locally and runs `tests/event-execution-postgres.spec.ts`. It stops its own processes afterward and retains machine evidence under `.isolated/postgres/`. It does not install or download software, accept a remote database URL or use Production credentials. This explicit suite is separate from ordinary hosted CI.
