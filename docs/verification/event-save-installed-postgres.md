# Offline Event save receipt contract gate

The reusable test is `tests/event-save-installed-postgres.test.ts`, with `tests/helpers/event-save-installed-postgres.ts`. Run it in the integrated source that includes B's corrected Event save receipt implementation:

`node node_modules/vitest/vitest.mjs run tests/event-save-installed-postgres.test.ts`

The test executes the actual receipt/store/append/read/replay implementation through a fixed loopback-only fetch-to-SQL bridge into an in-memory PGlite database. No network service is started. No Production URL, secret or operational data is used. Synthetic request actor identity resolution is fixed by the test; Production authentication/route authorization is not asserted by this narrower writer-contract gate.

The installed function definitions come byte-for-byte from `tests/fixtures/front-desk-bounded-save/installed-contract.sql`, SHA256 `e281153f666b1671d8533cb6b43fa31eeeb4f4e10ef659148650d0222d6fdcf2`, with its retained revision/preservation triggers. The operational event table enforces UUID identity and required fields. Function fingerprints are checked unchanged after every case. No proposed replacement RPC or SQL relaxation is installed.

The eleven cases cover invalid former namespaced ID and unsupported assertion-only commands, atomic combined Results/debrief plus UUID receipt, lost response with same-ID read-only replay, insert-only rejection with no Tools mutation/revision bump, both gated race orders, competing conflicting UUID rollback (including the revision journal), stale CAS, actor/event/date/plan/intent binding, and independently reading a rejection after its insert reply was lost. The accepted transaction cannot partially commit Tools if unique receipt insertion fails. A rejection insert that loses cannot falsely claim to have rejected an accepted save.

Gate source: B `c6a7dad0b2719e2071b5231f54dcddaccdf7236e`, tree `53fd3acce3d1a4401ec918fbb94a96509ab03b2f`; four runtime blobs independently bound to that exact commit. Eleven cases and focused test/source types passed. This was a single embedded Postgres engine with deliberately gated ordering, not multi-connection managed contention, full route/UI acceptance or a Production save. Initial local harness `limit2` typo failed six reads; it was corrected to `limit 2`, the failed output retained, and no production implementation exception was waived.
