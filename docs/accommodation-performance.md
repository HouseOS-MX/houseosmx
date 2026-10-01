# Cloudbeds filtered accommodation performance

This Lane D simplification uses verified Production base `1d698fe496e5be7729f1ecae0ec9e33357adbafc`. It supersedes the raw Accounting source architecture in candidate `c7bd620ad2a45093dd89936da6c26f8bfcdbea18`. No deployment is authorized or performed in this pass.

## Source and category definitions

Apapacho property `8335835769864192` uses Cloudbeds stock report **110: Rooms Sold, ADR, RevPar and Occupancy**, dataset **7: Occupancy**. The authenticated report UI was observed for open service date **2026-10-01** and completed service date **2026-09-30**. The Stay Date scope includes the start date and excludes the day after the end date. Reservation Source, Source Category, Reservation Status, Total Room Revenue, and the additional Source filter remain All.

The canonical room-type names are configured in `src/config/integrations/cloudbeds-apapacho.ts`:

| Category | Exact Cloudbeds Room Type values |
| --- | --- |
| DORM | `4 bed dorm`, `6 bed dorm`, `8 bed dorm` |
| PRIVATE | `1 PR el aqua melon f1`, `Double Bed Private Ensuite`, `Superior Double Bed Private Ensuite` |

`vols` is excluded. The first Private type produced no rows on the two observed dates; the other two supplied the filtered Private population. The UI grouping was validated using Room Type contains dorm / Private and separate exact Private checks. The provider sends an exact OR of the three configured names in each category. Native filter options expose names, not room-type IDs. Adding another sellable Dorm type requires adding its exact provider name; no room-size weights or physical-bed calculation is introduced.

Cloudbeds calculates Total Room Revenue, Rooms Sold, ADR, Occupancy, and Capacity. House OS names the filtered Dorm ADR **Dorm ABR**, and names the filtered Private ADR **Private ADR**. It uses native Occupancy, preserves signed adjustments, and applies no independent no-show policy. Adjusted Occupancy is a different report metric and is not substituted.

## Canonical read model

`src/server/accommodation-performance.ts` issues two read-only category summary queries for the exact requested period:

- POST `/datainsights/v1.1/stock_reports/110/query/summary?mode=Run&format=raw`
- GET `/datainsights/v1.1/datasets/7/updated_at` for source freshness

The existing Insights credential fallback remains `CLOUDBEDS_ACCOUNTING_TOKEN`, `CLOUDBEDS_ACCESS_TOKEN`, then `CLOUDBEDS_API_KEY`. No credential, environment, permission, schema, or grant is changed. The request uses the documented nested AND/OR CDF filters for `stay_date` and `room_type`. Categories load independently, so a failed Private query does not remove confirmed Dorm facts.

`src/domain/accommodation-performance.ts` owns the schema-v2 category model and reconciliation. A native rate is retained only when it agrees with the same filtered revenue / sold-accommodation facts within MXN 0.01. A mismatch withholds the affected category rate and exposes the issue. Zero sold accommodations produces an unavailable rate. Occupancy is the source percentage without interpreting a value below one as a fraction.

Exact category-period summaries are the active provider path. The complete daily-fact fallback sums source revenues and source sold counts before dividing; it never averages daily rates. Fallback occupancy requires complete source daily occupancy and capacity facts and uses summed source sold / capacity counts. Missing dates, mixed properties/currencies, missing category facts, or mismatched rates do not become complete period truth. The fallback does not reconstruct historical physical inventory.

Canonical cache keys are `accommodation-report-v2-<start>-<end>` with a two-minute TTL and bounded last-confirmed handling. The model carries property, currency, scope, source basis, source as-of, retrieval time, open/completed/mixed state, freshness, completeness, and category issues. Retrieval time never stands in for unconfirmed warehouse freshness. An open day is provisional. A completed service date may still receive provider adjustments. Future category economics are unavailable; the existing Expected Revenue forecast remains untouched.

Overview, Financial Reports, exports, and Atlas share this provider/model. Overview retains its existing Money Collected and Expected Revenue expressions. Reports retain existing Room, Bar, and House revenue calculations and financial-history access. Existing property ADR / RevPAR remain secondary diagnostics with explicit blended labels; complete period property diagnostics require actual source counts rather than inferred counts from rounded rates. The category endpoint retains `OWNER_FINANCIAL_PULSE`. Atlas adds one read-only `get_accommodation_performance` tool that returns the same provider result without a new formula.

## Removed source reconstruction

The active Lane D path no longer reads raw Accounting transactions, dated reservation assignments, current physical inventory or House OS bed blocks. Transaction attribution, sourceIdentifier/subSourceIdentifier joins, booking-room deduplication, transaction pagination, Accounting amount-scale interpretation, and category-to-DFR residual gates have been removed from this path. Existing Accounting used for Money Collected is preserved. No physical room configuration, no-show treatment, Forecast, Parrot, Scheduler, MIN/PAR, DOB/Birthday, Physics, Three S, authentication, RLS, migration, or other protected workflow is modified.

## Observed comparison and acceptance limits

| Service date | Category | Total Room Revenue (MXN) | Rooms Sold | Cloudbeds ADR / candidate category rate | Occupancy / candidate occupancy |
| --- | --- | ---: | ---: | ---: | ---: |
| 2026-09-30 completed | DORM | 18,267.62 | 92 | 198.56 / 198.56 | 85.19% / 85.19% |
| 2026-09-30 completed | PRIVATE | 5,100.57 | 6 | 850.10 / 850.10 | 100.00% / 100.00% |
| 2026-10-01 open | DORM | 32,976.29 | 105 | 314.06 / 314.06 | 97.22% / 97.22% |
| 2026-10-01 open | PRIVATE | 9,915.88 | 6 | 1,652.65 / 1,652.65 | 100.00% / 100.00% |

Both native JSON report exports were passed through the actual candidate pure model. All eight rate/occupancy comparisons passed. Source capacity was 108 Dorm and 6 Private per day, supplied by Cloudbeds. These capacities were not reconstructed from House OS room maps. The native two-day filtered rate summaries were Dorm 260.12 and Private 1,251.37, consistent with total revenue / total sold counts.

The exports/UI only exposed relative source freshness. Their absolute warehouse as-of remains unconfirmed in the comparison model. This bounded source-export-to-model comparison does not prove an authenticated candidate server round trip.

**Direct authenticated candidate provider retrieval and live Overview/Reports acceptance remain NOT TESTED.** No Production credentials were extracted into a local environment, and this candidate was not deployed. The public API specification confirms the summary envelope `{total, metrics}` and filter contract, but does not publish a concrete populated metric dictionary example. The normalizer accepts nested CDF aggregation dictionaries and observed UI composite column identities; actual property-specific API output still requires verification. Unknown/conflicting shapes fail closed. A total at or above the documented Run record bound of 12,000 is conservatively withheld pending verification of full summary coverage.

Technical checks and isolated synthetic operator checks are reported separately in the Atlas handoff. Neither substitutes for the unobserved authenticated provider round trip. No raw Accounting identifier join is a remaining acceptance requirement.

Official references: [Data Insights API](https://api.cloudbeds.com/datainsights), [public OpenAPI definition](https://api.cloudbeds.com/datainsights/openapi.json), [reporting and freshness](https://developers.cloudbeds.com/v1.2/docs/accounting-reporting-business-intelligence).
