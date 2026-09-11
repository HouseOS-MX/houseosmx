# Daily operational reporting retention

## Current Production behavior

PR #95 adds a reporting checkpoint independent of Daily Brief publication. The checkpoint records the first eligible LIVE Cloudbeds observation obtained at or after the 07:00 `America/Mexico_City` operating-day boundary.

Canonical scope:

`operational-reporting-daily:{propertyId}:{operatingDate}`

Measurement basis ID:

`CLOUDBEDS_07_00_OPERATING_CHECKPOINT_V1`

Retained values:

- `guestsInHouse`
- `arrivals`
- `departures`
- `occupiedUnits`

Each document also retains property, operating date, capture time, Cloudbeds domain/service date, source observation time, canonical synchronization time, source revision, freshness, completeness and any unavailable issue.

## Capture rules

- Before 07:00 CDMX, capture returns `NOT_DUE` and writes nothing.
- The Cloudbeds snapshot must be `LIVE`, use the requested service date and have source/synchronization timestamps at or after the boundary.
- All four values must be finite nonnegative integers.
- A valid capture persists `COMPLETE`.
- A source failure or ineligible snapshot persists `UNAVAILABLE` with all four values null and a truthful issue.
- A stored COMPLETE record is immutable. Retry returns it unchanged.
- Repeating the same unavailable capture does not rewrite an existing unavailable record.
- Canonical revision checks prevent concurrent duplicate or partial results.

## Query rules

`GET /api/reports/operational-daily`

The route requires an authenticated user with `REPORT_GUEST_VIEW`. It accepts one date or a start/end range of at most 366 dates.

Every requested date is returned as:

- `COMPLETE` with its checkpoint;
- `UNAVAILABLE` with null values and its issue; or
- `MISSING` with no checkpoint.

Missing and unavailable dates are listed separately. `guestDayObservations` is returned only when every requested date is COMPLETE. It is the sum of daily observations and **is not a unique-guest count**.

## Relationship to Daily Brief

The reporting checkpoint and Daily Brief are separate immutable observations. They may differ if captured at different times or if their projections use different definitions. Comparisons must include each source observation time and measurement basis.

Production example, 2026-09-11:

- Daily Brief snapshot: 82 guests from Cloudbeds `today.asOf` `2026-09-11T13:05:03.748Z` (07:05 CDMX).
- Operational checkpoint: 67 guests, persisted after the PR #95 release during the afternoon.

The difference is explained by nonidentical observation times. It is not evidence that either immutable record should be rewritten.

## Known limitations

- Retention starts when the checkpoint application path is deployed and naturally runs; earlier dates remain explicit gaps.
- The initial post-release date may be captured later than 07:00 if the code was deployed after the boundary. It remains the first eligible LIVE observation at or after 07:00, and the capture timestamp discloses that fact.
- Current coverage is limited to the four listed Cloudbeds measures. It does not include unique guests, collections, Cash, Bar, room readiness or physical-bed occupancy.
- Natural multi-day Production continuity remains under read-only observation. Do not backfill missing dates from current state or Daily Brief without proven checkpoint equivalence and provenance.
