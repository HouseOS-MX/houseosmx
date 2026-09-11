# Historical financial reference — current Production behavior

## Authority and storage

`RAW SOURCE → VERSIONED NORMALIZATION → CALCULATED BENCHMARK → READ-ONLY MONEY PANEL`.

The existing managed shared-document store holds `historical-financial:<property>` with optimistic revision/CAS protection. This namespace is not registered with the generic shared API. Only the dedicated authenticated financial-history route can import. No schema migration is required.

Imports preserve the exact original bytes (base64), SHA-256, filename, property, actor, import instant, confirmed business year/currency, normalization version, source cell references and quality warnings. Same hash + year/currency + normalization version is idempotent. The current bounded Production route accepts no different source while the historical scope is nonempty; support for another source requires a separate review rather than silently appending or replacing history. Original downloads require `MONEY_CONTROL`. Financial readers can inspect normalized evidence.

GET uses financial-view capability plus explicit property access. Import additionally requires `MONEY_CONTROL`, the exact authorized actor/property/source manifest, the canonical Production storage identity and a bounded permit with an active time window. The permit is absent by default, so Production import is currently disabled. No writes go to Payments, Cash, Cloudbeds, Parrot or current financial history. Genuine storage failures remain failures; no import success is shown before CAS persistence succeeds.

One reviewed Apapacho source was imported through the temporary bounded permit and is now retained at revision 1: 35 dates, 285 separate expense lines and 33 conflicting values preserved as unknown/null. The permit was removed after verification. This completed import is historical evidence; it does not create continuing import authority.

## Reviewed source interpretation

Mario confirmed January/February 2025 and MXN. Reception is **historical collections**, not revenue earned on the stay date. The reviewed adapter accepts the supplied 57-column layout; it is not a general spreadsheet inference engine.

Accepted as recorded claims: dated gross/net processor fields, Reception cash, Bar cash and separate expense lines. Derived: listed Reception card + cash and Bar processor + cash, only when every component is known. These are collection/receipt totals, not accounting revenue or profit. Source claims are not independently verified bank/PMS/POS facts.

Overlapping cells that disagree remain CONFLICT/null. Missing or invalid amounts remain UNKNOWN/null. Summaries are diagnostic and never additional transactions. Contradictory net totals cannot override their components. Expense families remain separate; their overlap/completeness is unestablished. Nearby category summaries are not line-item classifications and are not mapped into the live expense taxonomy. Unparseable expense dates remain null with raw dates retained. Raw source bytes preserve unsupported values too.

Not established: accounting recognition, complete expenses, liabilities, profit, fee-policy assumptions, event equivalence, historical PMS/POS provenance or reliable row-level expense categories.

## Calculation boundary

- Dates are Mexico City **calendar** dates, not the 07:00 operating-day boundary.
- Selected day, Monday-to-date week, month-to-date and custom periods (maximum 366 days).
- Primary: same calendar dates in prior year. A nonexistent prior-year February 29 is missing coverage, never shifted to March.
- Secondary: each date minus 364 days; same weekday, without claiming holiday/event equivalence.
- Reference = sum of integer-cent facts only if every requested day has an unambiguous value. Otherwise reference is unavailable; known-day coverage is disclosed.
- Future compatible actual adapter: variance = actual − reference; percent = variance / reference × 100, unavailable for zero denominator, incomplete coverage or mismatched basis.
- Current actual/variance remain unavailable for this CSV because comparable authoritative collection measures are not established. Cloudbeds room revenue, Parrot totals and Money requests are never substituted.
- Revenue mix requires comparable recognized-revenue numerator/denominator with complete coverage. This file does not establish that basis; no accounting revenue mix is asserted. Recent 4–8 week and expense-category adapters remain unavailable pending adequate canonical evidence.

Benchmarks are calculated, never permanent budgets or expectations. The future EXPECTED → ACTUAL → VARIANCE → EXPLANATION → ACTION model must retain basis/coverage gates and separate Signal policy. Negative variance alone creates no Signal. Financial Health and Bar may consume this same domain service later; this change does not modify those live surfaces.

## Operator behavior and acceptance

Money → Payments → Historical financial reference. Comparison filters persist in the URL across refresh. Reference/current period, method, measure, source coverage, import version and evidence are visible. Actual and variance clearly say Unavailable when incompatible. Import pending/success/failure is explicit. Re-import reports no duplicate; stale concurrent imports fail without partial writes.

Focused tests cover parser/provenance, ambiguity, totals, dates/leap boundaries, formulas, idempotence, financial/property authorization, Production import denial, raw recovery, CAS and storage failures. Hosted acceptance must independently demonstrate import → feedback → comparison → refresh → second financial role; API/build success alone is insufficient.

## Future Production import

Raw private source data remains excluded from GitHub. Any additional Production import requires a new explicit decision naming the source hash, metadata, reviewed normalization version, authorized actor, property and bounded permit window. Verify byte recovery, expected counts, null/conflict coverage, idempotence and unchanged live Money/Cash/PMS/POS records before accepting another import.

Rollback of application code removes the projection; separately stored historical imports remain recoverable. No automatic deletion or rewriting of historical imports. Growth beyond a small reviewed collection of files requires a separately reviewed storage/size design, not silent truncation.
