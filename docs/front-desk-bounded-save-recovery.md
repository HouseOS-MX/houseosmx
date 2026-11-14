# Bounded Front Desk save — compatibility recovery artifact

Prepared separately from reviewed Draft PR #416. Its application/runtime source,
primary SQL, guards and four schedules remain byte-identical to reviewed HEAD
`ed78a7605c9d41e269a33824856632378f759dc7`, tree
`18588f2a41130431d1f9c2fc9dceadf6eade9c41`. No Production action occurred.

## Exact recovery decision

**Do not promote the stock old application as a standalone rollback.** An
isolated negative control started with 300 audits and active original guards.
The old producer prepended one audit and applied its 250-entry cap. The ordinary
save returned success while retaining only 249 originals: 51 historical audits
were lost. Existing case/disposition guards do not prohibit this audit deletion.
Simply adding a rejection guard would make that old producer fail; it would not
prove usable recovery.

The compatible alternative is a **SQL writer recovery with the reviewed bounded
application retained**, not an old-deployment rollback. Replace only the new
`houseos_commit_front_desk_house_delta(text,text,uuid,bigint,jsonb)` implementation
with the standalone reviewed recovery proposal. Its validation, allowlists,
canonical audit merge, CAS, operation identity and receipt code are unchanged.
It calls the existing unchanged `houseos_commit_shared_documents` transaction
engine instead of issuing the new direct UPDATE.

The wrapper carries only operational state into that engine. The existing H1B
engine restores the canonical archive under its original locks/checks. Full
legacy JSON construction remains inside PostgreSQL and is not echoed over HTTP.
No old audit cap returns. Unchanged case/history guards and revision journal run;
the operation receipt remains atomic in the outer transaction. Receipt failure
rolls back the inner legacy save too. Earlier receipts remain valid and retries
cannot create a second write.

Audits are protected by the non-deleting bounded merge, not by an invented audit
trigger. Case/disposition/history guards and archive preservation retain their
existing responsibilities. No original function, trigger, table, ACL, owner,
credential, schedule or operational record is replaced or restored.

## Exact artifact and checks

- SQL: `database/proposals/front_desk_bounded_save_recovery.sql`
- SQL SHA256: `4956a03e312195ef42c3308d7b9d198811ca859014f04d25cc776a13aec3f469`
- Required pre-recovery new-writer function MD5: `1b829d1da85503b30a7543d804d465e8`.
- Expected recovered new-writer function MD5: `58c702d648157fc8cdadfd15bb2b2d86`.
- Only that new function changes. Its OID, owner and ACL are retained; helper,
  receipt reader and all original transaction/history definitions stay unchanged.
- Exact-source, active guard/journal, owner and service-only ACL preconditions
  fail closed. A second application of the recovery SQL is rejected for inspection.

Nine focused recovery checks and three native PostgreSQL 17.11 checks passed.
The actual unchanged application adapter completed consecutive saves with 300
retained audits, yielding revisions 8 and 9 and 302 audits. Native independent
backends demonstrated duplicate delivery/CAS contention. Two actual native saves
above 250 audits completed within the unchanged eight-second budget, rather than
merely being rejected by a guard. All original audits, archive and unrelated data
remained available on canonical readback. Role/property/actor denials, unchanged
ACL/owners/triggers, prior receipts and receipt-failure rollback were checked.

Complete SQL timing, isolated 38.24 MB canonical fixture with 903 cases, 62
protected dispositions, 187 audits and 16,587 ordered archive snapshots:

| Path | Elapsed ms, three samples | Backend CPU ms |
| --- | --- | --- |
| Existing legacy contract | 721.7 / 659.4 / 637.2 | 515.625 / 531.25 / 515.625 |
| Compatibility recovery | 691.7 / 703.5 / 632.8 | 593.75 / 578.125 / 500 |

The compatibility path is roughly legacy-cost SQL, **not** the primary candidate's
faster direct-update path. Its argument remains 1,553 bytes and response 379 bytes;
the full state_json rewrite and old engine's history/serialization costs remain.
An initial prototype unnecessarily carried the archive through the wrapper and
took 1.18–1.34 seconds; that extra copy was removed and both measurements retained.
These are isolated measurements. Production recovery speed and genuine cycle
acceptance are NOT TESTED and must not be inferred from this table.
Disposable native clusters were stopped; no Production process was touched.

## Controlled use — separate authorization still required

1. Before first release, Control reviews this exact recovery source and accepts
   SQL-only compatibility recovery as the standby strategy. No automatic stock
   application rollback should be configured or claimed safe.
2. If recovery is later required, preserve all state and receipts; classify any
   uncertain in-flight operation by its canonical receipt. Obtain exact-source
   authorization, verify serving/database identity, source fingerprints, owner,
   permissions and active guards. Do not replay a save or restore older data.
3. Apply the standalone recovery SQL once through the approved confirmation route.
   It keeps the same House advisory lock and revision rules, so old/new in-flight
   implementations remain mutually serialized. If execution is ambiguous, inspect
   committed catalog state; never resubmit automatically.
4. Verify only the expected new-writer fingerprint changed, ACL/owner and all
   original functions/triggers stayed intact, and canonical history/receipts are
   unchanged. Keep the bounded application running; do not reinstate the 250 cap.
5. Observe a genuine scheduled save, its bounded receipt, canonical revision and
   retained history, plus health/freshness. No forced producer or test record.
   If legitimate writes still fail or time out, report recovery incomplete and
   return to Control. Do not call a blocked writer recovered.

This standby covers a defect in the new SQL persistence implementation. It does
not claim to undo arbitrary defects in the application adapter, permissions or
other releases. Such a defect needs a separately reviewed forward application
correction. If Control requires a stock deployment rollback instead, that remains
unestablished; do not edit the reviewed runtime or claim that prerequisite passed.

## Publication status

Draft PR #416 remains at its exact reviewed head. Hosted run 43545030062:
8,617 passed / 17 baseline-identical failures / 59 skipped. Failure names and
assertion messages match released baseline run 43530274947. The two additional
skips are explicitly opt-in native tests that passed locally. Hosted build/browser
stages were skipped. CI is NON-GREEN; no new waiver or Production approval exists.
The primary candidate's 109 checks, application types/build and exact 45 inherited
repository diagnostics remain its accepted evidence. Recovery adds no application
source change and needs no repeat application build or broad suite.
