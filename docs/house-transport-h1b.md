# H1B House transport and archive preservation

Proposed correction only. No Production SQL, data, operating mode, permissions,
users, sessions, deployment or release branch was changed during development.
Baseline: `e44c82b4eff4f0b30f04539801c0dd7b8534b527` on
`house-os-3-11-parity`; Production `houseosmx.vercel.app`, deployment
`dpl_7oJwGx8XMwZn1ETXPoaQAaUav5xv`, Supabase `ovpcjlrafcvqiholopfd`.

## Contract

The complete archive remains in `houseos_shared_documents.state_json` under
`developmentTaskArchive`. There is no second copy, archive table, history
deduplication, data migration or truncation.

Ordinary House reads use `houseos_get_operational_house()`. PostgreSQL removes
the archive before HTTP serialization. Batched reads separate House from the
other scopes so `select=*` cannot accidentally fetch its archive. Owner/ALL and
other authorized browser projections and client write preparation also omit it.

`houseos_commit_shared_documents(jsonb,jsonb,text)` retains the existing ordered
advisory locks, all-revisions-before-any-write checks, row locks, assert-only
guards and durable-event transaction. For House only, it discards submitted
archive content and retains the canonical archive from the locked row. Both
successful and conflict envelopes omit the archive. The existing
`houseos_save_shared_document(text,jsonb,bigint,text)` wrapper remains unchanged
and delegates to that transaction function. Existing non-House serialization,
events, authorization and revision semantics remain unchanged.

On a DEVELOPMENT operating-date advance to the actual current House day, the
transaction prepends one snapshot of the locked canonical tasks before clearing
the active tasks. Submitted history is never used as an append source. This
supports old application rollover callers as well as compact callers. A stale
revision cannot append; a same-day retry cannot append again. Backwards dates
and future-day rollover targets fail closed. The established autonomous SQL
rollover function remains unchanged and continues appending directly under its
row lock. Concurrent SQL/application rollover is tested for one append.
PILOT/LIVE archive carry-forward is unchanged. SQLite has the same preservation
and canonical-source append behavior for isolated local operation.

Historical retrieval is `GET /api/house/development-archive?entry=0&offset=0&limit=25`.
The application requires an authenticated user, existing `SYSTEM_MEMORY`
permission and the configured property's existing access. The database RPC is
read-only/STABLE and executable only by `service_role`. Each page contains one
entry's known metadata and at most 25 task snapshots. Pages exceeding 256 KiB
fail closed with an explicit error; request fewer tasks. Returned revision and
entry count let a reader detect a concurrent prepend and restart pagination.
No operating-day read barrier or write is invoked for history retrieval.

## Isolated evidence and reproduction

Synthetic fixtures contain 37 ordered daily entries, 16,587 task snapshots and
1,068 distinct archived task IDs, including repeated daily snapshots. The House
fixture is approximately 14.9 MB. No Production guest records or credentials
are copied. The standalone SQL test uses real PostgreSQL 17 and independent
connections for concurrency, not a mocked database.

Run the existing Vitest suite, plus:

```powershell
# A dedicated disposable PostgreSQL cluster must already listen on loopback.
$env:H1B_PSQL = '<absolute path to psql.exe>'
$env:H1B_DISPOSABLE_POSTGRES = '127.0.0.1:55471'
$env:H1B_EVIDENCE_DIR = '<local evidence directory>'
node scripts/test-house-transport-postgres.mjs
npx vitest run tests/house-transport-postgres-http.test.ts
```

The driver creates a fresh `h1b_archive_contract_<timestamp>` database and refuses
remote hosts. The HTTP integration uses the real application storage client and
real SQL behind a loopback RPC protocol harness. It does not claim a hosted
Supabase/PostgREST deployment was exercised. The integration test is skipped in
ordinary CI when no disposable PostgreSQL is explicitly provided, and was run
separately during H1B acceptance.

`e2e/zz-house-transport.spec.mjs` exercises an ALL Owner's normal condition record,
save feedback, audit retrieval, refresh, a separate Manager's canonical readback,
old-client archive clearing attempts, conflicts, bounded history and role/property
denials in disposable local browser storage. The existing B3 browser regression
separately verifies provider interruption, paused editing, recovery, identity
separation and genuine session loss. Production field acceptance is NOT TESTED.

The full suite retains three baseline failures (one activity recurrence and two
Average Guest Spend governance tests). Repository-wide type debt is reported
against the exact baseline; application types and optimized compile/generation
are checked separately. CI must not be described as green.

## Production migration proposal — separate authorization required

1. Reverify release SHA, serving SHA, Vercel project/deployment/alias and Supabase
   project independently. Stop on any drift; reconcile/review a new candidate.
   Confirm migration `0024` is unallocated. Confirm database backups/PITR coverage
   and restore capability with the database owner; backup availability is not
   inferred from this local test.
2. Obtain explicit approval for SQL and the exact application release. Arrange a
   controlled write-quiescence window covering House writers and the operating-day
   scheduler; preserve operator drafts and drain in-flight old RPC calls. Do not
   apply while old function bodies can still execute. The migration's table lock
   is additional serialization, not a substitute for draining those calls.
3. Capture full canonical House revision, operational date, current task/case
   counts, whole-state and archive fingerprints, every archive entry's ordered
   fingerprint and snapshot count, and the existing function definitions/ACLs.
   Secure the full encrypted backup server-side; do not export guest data to test
   environments. Recheck counts from that release window; future legitimate
   additions must be preserved, not forced back to the earlier 37-day snapshot.
4. Preconditions enforced by SQL: transaction definition MD5
   `ed06b7ae670855b40f25b3038c88757c`; save wrapper MD5
   `1c64d334ec02d451baa59bfb3f93771f`; neither existing writer executable by
   anon/authenticated; new read functions absent. Inspect the exact existing ACL
   and owner as well. Stop on mismatch. The tested existing ACL is
   `{postgres=X/postgres,service_role=X/postgres}` for each writer.
5. Apply `database/migrations/0024_house_operational_transport.sql` as one approved
   transaction. It replaces only the transaction function, creates the two bounded
   server read RPCs, restricts those new RPCs to service_role and reloads PostgREST's
   schema cache. It performs no data rewrite, table creation, cron edit or existing
   user/grant change. Existing writer ACLs are retained by CREATE OR REPLACE.
6. Before resuming writes, compare all pre/post canonical fingerprints, revisions,
   archive ordering, counts, existing function ACLs and non-House behavior. A DDL-only
   migration must leave canonical data byte-equivalent in PostgreSQL JSONB form.
   Exercise read-only RPCs and anonymous/unauthorized denials. If anything differs,
   stop before application deployment and report it; do not repair data automatically.
7. SQL precedes application deployment: new application reads require the compact
   RPC and fail visibly if it is absent. The SQL contract accepts existing ordinary
   and multi-document callers, including old clients submitting full/empty/stale
   archive fields. Authorize and deploy only the separately reviewed exact merge
   using the established Production process, then resume legitimate operation.
8. Verify alias, deployment, serving SHA, health, database identity, payload sizes,
   normal legitimate save/readback/refresh, another authorized role and the next
   real rollover. Reconcile the complete archive, including legitimate new days.
   Do not create synthetic Production records or manufacture provider outages.

## Recovery and stop conditions

Keep the current Production application deployment as the application rollback
candidate. Reverting only the application leaves the new SQL preservation contract
in place and can reintroduce large reads, but does not remove archive protection.
**Never restore the old transaction function while compact application/client
writes can occur:** that would turn omitted archive fields into deletion again.
Prefer a reviewed forward correction retaining database preservation. Any SQL
reversion needs a separately approved quiescence and compatibility plan.

Never overwrite the complete House row from an old backup: that would lose newer
operational, financial, case and archive additions. If any corruption is suspected,
stop writes under a separately authorized incident procedure, retain evidence,
compare current and backed-up ordered entries, and return a precise recovery
proposal to Control. No automatic archive restore, deletion, deduplication or
operating-mode change is authorized by H1B.

The originally reported HTTP 413 path was not reproduced on Production here.
The isolated House request/response paths are compact and preserve history. Old
open clients may still submit oversized cached requests and need a normal refresh;
database compatibility protects history but cannot bypass a hosting request-size
limit before the application receives a request. Production incident resolution
remains NOT VERIFIED until the actual affected path is observed after approval.

M1 is not reopened. The Production DEVELOPMENT mode, 453 tasks and 151 source
guest cases remain outside this correction's write scope.
