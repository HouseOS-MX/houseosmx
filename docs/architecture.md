# House OS Architecture

## Canonical Production basis

This document describes Production at merge SHA `631d34f51d0900e80e7e8cd3252c33c0aa78cfcc`, including releases #89–#95. The reviewed source tree is the equivalent PR #95 candidate tree at `4496cdcf5f2cb8dcf7050af352bed04936568864`.

House OS is a configurable operating engine:

1. **Code defines capabilities** — Requirements, work, evidence, verification, exceptions, events, room state, guest care, Money and audit history.
2. **Property configuration defines standards and workflows** — Apapacho policy is configuration and published operating truth, not a reason to weaken reusable boundaries.
3. **Authoritative sources define current facts** — Cloudbeds, Parrot and governed House OS records determine what is true now.

The core operating loop is:

`SIGNAL → REQUIREMENT → OWNER → ACTION → EVIDENCE → VERIFICATION → HISTORY`

A button click or checked box is not completion. Canonical persistence, required evidence, authorized verification and retrievability after refresh are part of the result.

## Current operational authority and historical reporting

House OS keeps two kinds of truth separate:

- **CURRENT OPERATIONAL AUTHORITY** answers what is true and actionable now. Cloudbeds owns reservation, guest, assignment, occupancy and PMS facts. Parrot owns Bar/POS transaction facts. Governed House OS records own Requirements, work, evidence, verification, handover, Money and audit state.
- **HISTORICAL REPORTING RECORD** retains a time-bounded observation of authoritative facts for later reporting. It does not replace or rewrite the current source.

Historical records must preserve source, measurement basis, operating or calendar date, capture time, completeness and unavailable states. Missing history is not reconstructed from today's state and unavailable values are never replaced with zero.

## Operating day and current obligations

The Apapacho operating day changes at **07:00 America/Mexico_City**. Day-sensitive reads ensure rollover before returning state; the 07:05 Daily Brief publication gate remains a separate step.

Canonical, nonterminal Requirements that still represent proven current obligations can survive operating-day boundaries. In DEVELOPMENT mode the current-Requirement projection preserves governed current obligations while excluding unbound legacy snapshots and source records that no longer have current authoritative coverage. It does not alter original timestamps, mark work verified or infer clearance from age or a resolved source status.

Generic runtime tasks have a different DEVELOPMENT behavior: rollover archives them as development/test work rather than carrying them into staff-performance reporting. This distinction is intentional. A canonical Requirement and a transient task projection are not interchangeable.

## Front Desk and Handover

Front Desk consumes current Cloudbeds and House OS state. Handover is a projection of relevant current Requirements, not a second source of truth.

- Each Handover item links to its permission-protected canonical Requirement.
- Ownership transfer retains the Requirement ID, original clocks, blockers, dependencies, evidence and history.
- The outgoing owner remains responsible until the named receiver explicitly accepts.
- Handover reports incomplete or unavailable source coverage; an empty projection does not prove that no work remains.
- Resolved or no-longer-current records are not copied into a new Handover record merely to preserve history.
- Front Desk drawer blind-count controls remain unavailable when a governed count/reconciliation path is not established. Cash Requests do not substitute for drawer reconciliation.

## Bar source and reporting semantics

Parrot is authoritative for Bar transaction facts. House OS stores current snapshots and paginated closed-day archive facts with source provenance.

- **LIVE** — the current open day has a fresh, complete-enough authoritative Parrot snapshot for intraday reporting.
- **COMPLETE** — a closed day has eligible authoritative full-day archive coverage. A pre-close intraday snapshot cannot become a completed historical day.
- **STALE** — a last-known current-day value remains visible after a refresh failure and is explicitly labelled last known.
- **UNAVAILABLE** — authoritative source truth cannot be obtained and no eligible last-known value is available.
- **INCOMPLETE** — required coverage is absent or ineligible. Missing values do not become zero and incomplete days are excluded from complete-period calculations.
- **CONFIRMED ZERO** — an eligible authoritative source explicitly establishes zero; it is distinct from stale, unavailable and incomplete.

The Apapacho Bar targets are **MX$17,000 per day** and **MX$119,000 per Monday–Sunday week**. Closed COMPLETE days below MX$17,000 are shown as below target. The current open day is evaluated as an intraday pace observation rather than a closed-day miss.

Live pace is source-backed and requires at least seven COMPLETE positive-revenue Parrot days. House OS builds a general cumulative curve from the median and lower quartile of those days:

- **ON PACE** — current LIVE revenue is at or above median expected revenue by the current CDMX time.
- **WATCH** — below the median but at or above the lower-quartile line.
- **AT RISK** — below the lower-quartile line.
- **NOT ESTABLISHED** — the sample or current-hour evidence is insufficient.

The Bar consumption chart represents active Parrot sold-item quantity per hour on the explicitly displayed House OS operating-date basis. It does not infer consumption from revenue or missing source rows.

## Cloudbeds canonical refreshes

Cloudbeds reads are cached in property-and-domain-specific canonical scopes. When multiple requests in one server runtime discover the same scope is expired, they await one in-flight refresh. This produces one upstream refresh for that property/domain within that runtime and gives waiting readers the same canonical result.

**Known limitation:** the in-flight map is process-local. Separate Vercel function instances can still initiate separate refreshes. Cross-runtime distributed coalescing is not implemented.

The existing TTL, retry/backoff, 15-minute stale allowance and fail-closed boundaries remain in force. A short source interruption may return clearly labelled last-known STALE truth. When the stale allowance is exhausted, the source is UNAVAILABLE.

Where upstream evidence is known, API failures retain one of these categories:

- `RATE_LIMITED`
- `TIMEOUT`
- `AUTHENTICATION`
- `UPSTREAM_UNAVAILABLE`
- `MALFORMED_RESPONSE`
- `UNKNOWN`

House OS does not guess a category. Failed refreshes do not partially overwrite canonical state.

## Daily operational reporting checkpoints

PR #95 introduced an independent daily reporting checkpoint. Its canonical scope is:

`operational-reporting-daily:{propertyId}:{operatingDate}`

At the first eligible LIVE Cloudbeds observation at or after **07:00 CDMX**, House OS can retain:

- guests in house;
- arrivals;
- departures;
- occupied units.

The record includes the source observation and synchronization timestamps, service date, source freshness, capture time, property and measurement-basis version.

A COMPLETE checkpoint is immutable: retry returns the existing completed record rather than silently rewriting it. Repeated capture is idempotent, and one date has one canonical scope. An unavailable checkpoint stores null values and its issue rather than false zeros. Range queries return explicit `MISSING` and `UNAVAILABLE` dates and withhold aggregate guest-day observations unless every requested date is complete.

**Guest-day observations are not unique guests.** Summing daily guests-in-house observations counts presence on each observed day; it must never be presented as a count of distinct people.

The checkpoint is independent of Daily Brief publication. A same-day Daily Brief may differ because it is an immutable observation at a different timestamp or may use a different projection. For example, on 2026-09-11 the Brief retained 82 guests from a 07:05 CDMX Cloudbeds observation, while the first post-release reporting checkpoint retained 67 guests from a later afternoon observation. Neither should be treated as wrong without comparing measurement time and basis.

## Historical financial workbook reference

The imported Apapacho workbook is immutable historical reference evidence, separate from current Cloudbeds, Parrot, Payment and Cash authority.

The canonical inventory is **7 direct historical measures + 2 derived historical measures = 9 supported historical-reference measures**. Production contains one reviewed source revision with 35 calendar dates, 285 separate expense lines and 33 conflicting values retained as unknown/null. Exact source bytes, hash and normalization provenance remain recoverable.

Workbook-to-current comparison remains unavailable measure-by-measure unless economic basis equivalence is proven. Similar labels do not establish equivalence. The workbook does not establish profit, earned room revenue, complete expenses, accounting reconciliation, budget performance or current variance.

Production import is disabled when the bounded permit is absent. The completed one-time import did not grant ongoing import authority.

## Money Control

Payment and Cash workflows are separate. A Payment follows:

`REQUESTED → REVIEWED → APPROVED → SCHEDULED → PAID → VERIFIED`

`PAYMENT_REQUEST_CREATE` can create only a REQUESTED payment. Later transitions require `MONEY_CONTROL`, retain actor identity and append payment history, and use canonical revision checks. Approval is not payment; payment is not verification.

The current `payment-record-check-v1` verification is an authorized check of the House OS payment record and available operator references. It is **not** bank reconciliation, proof that external evidence content was independently validated, or an independent-person review. The current policy does not introduce mandatory evidence, thresholds or dual approval. Cash Requests and drawer/custody controls keep their independent authority boundaries.

## DEVELOPMENT-mode status

Production currently runs in functional **DEVELOPMENT** mode. Current operational source truth and governed current Requirements remain visible, but staff accountability and escalation are observational rather than authoritative performance judgments.

Current limitations:

- unresolved timestamp-readiness records remain diagnostic and are excluded from timing consequences;
- legacy unverified obligations require current-obligation review or authorized evidence-backed historical clearance;
- Handover can truthfully report incomplete coverage when a required source or projection is unavailable;
- generic development tasks are archived at rollover rather than carried into staff accountability;
- several non-turnover escalation thresholds and assignment policies remain undefined;
- real-shift Front Desk field evidence is still required before changing operating mode.

At the 2026-09-11 Production review, the UI reported 99 timestamp-review sources and 69 legacy-verification-review items. These counts are dated operational evidence, not permanent architecture constants.

## Historical and superseded statements

The following older descriptions are superseded and must not be used as current architecture:

- Production is browser-simulation state.
- Supabase/PostgreSQL is only a future storage plan.
- Parrot is not connected to Production.
- Handover and Money Control have no canonical implementation.
- Production has historical-workbook architecture but no imported history.
- current obligations are always removed merely because DEVELOPMENT mode crossed an operating day.

The frozen Level 3.11 HTML prototype remains reference material only. Current code, canonical records and verified Production evidence take precedence when they disagree with the prototype or an older workstream note.
