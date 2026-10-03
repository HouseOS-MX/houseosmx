# Lane C: governed Average Guest Spend

Approved on 2026-10-02 in the Lane C task:

`EVENT_ATTRIBUTED_BAR_REVENUE / UNIQUE_EVENT_PARTICIPANTS`

The target pins `metric: averageGuestSpend`, `measurementScope: EVENT_ATTRIBUTED_BAR`, those exact numerator/denominator keys, and `unit: MXN per participant`.

Both inputs must have a finite nonnegative value, an explicit verified source/manual state, a named source and valid verification timestamp. Manual verification also requires its actor. Missing/unverified inputs or a zero participant count yield Unknown. No full-night revenue, attendance observation, in-house count, generic legacy total or previously stored manual Actual is substituted. The derived result is recomputed; only the canonical target definition and source facts are stored.

## Standard and occurrence governance

Selecting Average Guest Spend in Event Builder pins the approved definition. An existing editable draft offers an explicit definition correction. Saved published definitions are never normalized at read time. Results show Unknown and retain the original saved definition when it is incomplete or uses a different basis.

The existing Create Revision command uses `averageGuestSpendStandardRevision` for published Activity Standards containing this metric. It creates a distinct draft above all existing versions, retains unrelated planning fields, and records source ID/version, actor, timestamp and governed change in `changeNote`. Review/publication continues through the existing confirmed Tools save. Published/archived Average Guest Spend definitions and version identities cannot be edited in place. An existing unpublished revision may be corrected explicitly and its save records the governed change note.

Publication alone does not repin any occurrence. Management must explicitly use the existing recurring series upgrade or Apply Standard path. The existing upgrade records previous Standard ID/version and upgrade actor/time. Historical and started occurrences retain their original targets, explanations, facts and Standard links. Server validation additionally requires a corrected Activity target, Event Plan and Calendar occurrence to agree with the same published Standard definition. Bespoke Event targets retain the existing Event Builder save path.

## Pending canonical data changes at integration

This PR contains code and tests. Central integration, code merge/deployment and bounded canonical Standard activation were explicitly authorized on 2026-10-02. Re-read Production after code deployment; the snapshot and version proposals below are evidence of the earlier definition gate, not current mutation instructions.

Read-only inspection of Production Supabase `ovpcjlrafcvqiholopfd`, Tools revision 516, found seven incomplete saved occurrence targets:

| Occurrence | Disposition |
| --- | --- |
| `EVT-1790082260028-z9k4`, Mother Funkers, 2026-09-25 | Historical; retain Standard v1 and manual explanation |
| `EVT-1790021849112-54tl`, Karaoke, 2026-09-23 | Historical; retain Standard v3 and existing Results |
| `ACT-rec-1790726460953-2026-09-30` | Historical; retain Karaoke Standard v4 and manual explanation |
| `ACT-rec-1790726460953-2026-10-07` | Eligible only if still future/unstarted and not individually overridden at integration |
| `ACT-rec-1790726460953-2026-10-14` | Same eligibility rule |
| `ACT-rec-1790726460953-2026-10-21` | Same eligibility rule |
| `ACT-rec-1790726460953-2026-10-28` | Same eligibility rule |

For a metric-only Karaoke correction, prepare a new governed revision from the series' exact pinned source `STD-1790169533019-zyug` v3, preserving every unrelated planning field. At this snapshot, the highest Karaoke version is v5, so the proposed new revision is v6. Save/review/publish the new revision through the normal confirmed Standard path, then explicitly upgrade `REC-1790726460953`. Do not use a newer source version merely because it exists: that could include unrelated planning changes. The three historical occurrences above must remain byte-for-byte unchanged.

For future Mother Funkers occurrences, a new governed revision can be prepared from the latest published `STD-1790963009422-ov7c` v3. Existing v4 draft `STD-1790985575902-5tq9` is concurrent operator work and must not be overwritten; a separate proposal is therefore v5 at this snapshot. No existing future Mother Funkers occurrence is in the seven-target correction. Future scheduling must explicitly select the published governed version. Equivalent Activity/Event targets use the same approved definition; older differently scoped Standards require their own deliberate new version, never automatic attribution.

Re-read canonical state before applying any proposed revision. Allocate fresh IDs and recompute the next version from the then-current Standard family. Review the exact definition/occurrence diff and use expected-revision saves; conflicts require reload/review. No raw SQL, schema change, RLS change, duplicate metric store or testing write to Production is required. Integration does require bounded canonical Standard/version and eligible future occurrence data updates; code deployment alone does not repair existing pinned data.

## Technical validation

Focused tests cover the 9,000/30 = 300 example, excluded facts, missing/zero/unverified facts, sufficient provenance, currency/denominator labels, no duplicate Actual, readback, preserved Bar metrics, and historical links. Governance tests exercise the seven-occurrence shape: explicit upgrade changes four future targets while retaining all three historical records. An isolated SQLite test uses real authenticated shared Tools saves and Event Command reads across a fresh session. It performs no Production writes.

## Central integration validation

Reconciled with release `house-os-3-11-parity` at `23987f4a07c297b99342b83bf081000c25619912`, retaining A source Event provenance/CAS checks and B stable occurrence IDs, exact canonical inheritance, INCOMPLETE readiness and strict rejection of newly invalid actions. The shared authorization path applies both existing canonical inheritance and Average Guest Spend governance. Focused fixtures use canonical recurrence identities. A combined regression covers a governed metric upgrade with an inherited blank action and denial of a newly introduced blank action.

Integrated full regressions: 3,391 passed, 48 existing Postgres tests skipped. Production build passed. Type diagnostics: 42 on the exact base and candidate, zero new. Production Standard activation must use an authenticated confirmed save/review/publish and explicit eligible occurrence upgrade, with each mutation recorded separately.
