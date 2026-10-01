# Accommodation performance read model

Lane D initially started from verified Production commit `e534b4c5e7357352d97c5108668a8f46f6695455`. Production advanced during this work; the candidate was rebased without conflicts onto the newly verified live commit `a7fdb93acd6a86e8c5edbe8aabdc24c6f874edcf`, preserving released Lane B changes. This candidate is prepared for Atlas review; no release is authorized.

## Canonical metrics

| Metric | Numerator | Denominator |
| --- | --- | --- |
| Dorm ABR | Exact net Dorm accommodation revenue | Physical sellable Dorm bed-nights sold |
| Private ADR | Exact net Private accommodation revenue | Physical Private room-nights sold |
| Dorm occupancy | Dorm bed-nights sold | Dated sellable Dorm bed-nights available |
| Private occupancy | Private room-nights sold | Dated sellable Private room-nights available |

Period metrics sum underlying revenues and unit-nights before dividing. A zero denominator yields null, never zero or an inferred rate. Availability is independent of revenue reconciliation. Current blocks reduce available inventory; they do not undo an already sold booking night. Volunteer accommodation and virtual inventory do not become sellable physical nights.

## Authority and evidence

`src/config/properties/apapacho.ts` defines physical room kind. `mapCloudbedsUnit` in the existing Cloudbeds integration supplies exact room-label/ID mapping. Private rooms are 1, 3, 18, 22, 26 and 27; room 11 is volunteer accommodation. A Dorm mapping additionally requires an exact positive bed number and provider unit identity. No fuzzy category or capacity allocation is introduced.

The bounded source reads are:

* GET `https://api.cloudbeds.com/api/v1.3/getReservationAssignments?propertyID=<property>&date=<service-date>` for dated physical assignments. Each booking-room is keyed by exact `reservationID` + `subReservationID`.
* POST `https://api.cloudbeds.com/accounting/v1.0/transactions` for a read-only service-date search, with the existing Accounting credential and property header. Uses `filters`, `pageToken`, `limit:1100`, and `sort`; at most three pages under a shared 15-second deadline. Missing, repeated or truncated page coverage fails closed.
* Existing retained `finance-today`, `reporting-<date>` or caller-provided daily financial fact supplies the Cloudbeds report benchmark. Category loading never changes that benchmark, collections or Parrot totals.
* Current availability uses retained `pms-today` physical rooms and complete housekeeping block coverage plus raw current-day House OS open bed-block controls. It does not refresh PMS or trigger House rollover. Historical availability is null until exact dated inventory/block evidence is available.

Accounting revenue families are 1000 (room rate), 1100 (other room revenue), and 1200 (no-show), including A/R/V adjustments, reversals and voids with their provider signs. Cancellation (5000), taxes (8000), fees (8100), payments and other services are outside this room-revenue basis. Signed `amount` is retained in currency units, as shown in official Accounting examples; optional `currencyScale` describes decimal precision and does not authorize a factor-of-100 conversion. A malformed scale or unknown room-family code prevents complete coverage.

Only exact `sourceIdentifier` + `subSourceIdentifier` joins to the selected date's booking-room assignment attribute revenue. Internal Accounting `sourceId`, `subSourceId`, or `externalRelationId` are not presumed to be PMS physical-room IDs. Routed, orphaned, unassigned or unknown rows remain unmapped. There is no reservation-wide, proportional, rate-times-units or average-night allocation.

Duplicate identical transaction IDs count once; conflicting versions are withheld. Physical unit/date identity deduplicates assignment rows, extension booking segments and Private occupancy by guests. More than one physical assignment for the same booking-room on a service date is ambiguous; neither assignment is selected by guess. Cross-day moves use each dated source independently.

## Reconciliation and completeness

Known Dorm + Private + unmapped posted revenue = observed posted room revenue. `delta` is Cloudbeds report revenue minus that posted total. Complete category revenue requires full source coverage, deterministic attribution, no unmapped rows, valid source timestamps and an absolute delta of at most MXN 0.01. Unknown rows that net to zero still prevent complete attribution. Opposite daily residuals cannot cancel into a complete period.

The model retains property, currency, date range, source basis, oldest required observation timestamp, reference timestamp, open/completed/booked state, freshness, coverage flags and issue populations. These timestamps identify House OS observations; they do not claim an independently verified Insights warehouse update time. Financial total completeness and accommodation completeness are distinct. Confirmed category rates may exist with unavailable historical occupancy. Partial revenue is labeled as a known classified portion; missing rates are null. Completed dates may receive later provider adjustments. Mixed periods that include an open date remain provisional.

Daily evidence is stored in `canonical:<property>:accommodation-day-v1-<date>` with a two-minute TTL and explicit last-confirmed stale handling. Open-to-completed transitions force revalidation. Selected periods of more than seven days consume retained category evidence only; no historical category backfill is invented. A current/prior-year comparison can independently perform bounded reads for each short selected period. Future booked category metrics remain unavailable because exact booked-rate evidence is not established.

Overview and Financial Reports consume this same model. The category endpoint requires the existing `OWNER_FINANCIAL_PULSE` permission, and financial-period access retains its existing `FINANCIAL_HISTORY` permission. No grants are changed. Overview's category in-flight key is scoped to the authenticated user. JSON, CSV and summary exports include category units, freshness and reconciliation.

## Existing blended path and period correction

Production Overview's property ADR/RevPAR come directly from Data Insights classic Daily Financial room revenue; Today and Yesterday do not implement different House OS ADR formulas. PMS occupancy is a separate current population. Reports formerly reconstructed room-night denominators by dividing revenue by rounded reported rates, with a median availability fallback. This candidate removes that reconstruction. Direct single-day Cloudbeds property diagnostics remain available; multi-day property rates require explicit source counts. Room, Bar and House revenue arithmetic is unchanged.

## Required release evidence

Synthetic tests and local browser checks validate the implementation. Actual property-specific Accounting identifier joins, amount contracts, pagination completion, sold-night population and exact category-to-DFR reconciliation have not been captured together. Existing retained Production financial records contain totals, not that complete evidence. Successful real-source category reconciliation is a release gate; an unavailable split is not evidence of a reconciled split. No Production or Preview deployment, provider mutation, migration or Production test write is performed by this work.

Official references: [Accounting](https://developers.cloudbeds.com/docs/accounting), [Accounting transaction search](https://developers.cloudbeds.com/reference/listtransactions-1), [dated assignments](https://developers.cloudbeds.com/reference/get_getreservationassignments-2), [room revenue code mapping and split inventory](https://developers.cloudbeds.com/docs/business-intelligence-and-reporting), [Daily Financial Report](https://myfrontdesk.cloudbeds.com/hc/en-us/articles/231975187-Daily-Financial-Report), [reporting latency](https://developers.cloudbeds.com/v1.2/docs/accounting-reporting-business-intelligence).
