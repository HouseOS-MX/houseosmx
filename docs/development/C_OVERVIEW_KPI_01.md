# C-OVERVIEW-KPI-01 — target authority and coverage

Draft only. Base: `3f5f7b753ed16070d85d81c8e0ca6df17179aa0d`.

## Authority established before implementation

- Production alias and release branch independently matched the base on 2026-10-23 at 18:00:55 UTC. Deployment `dpl_By1ZVckqSHUBuvbkLK6u1cMPFuGD` was READY; health and managed storage were healthy.
- Read-only Production query of `houseos_shared_documents` for scope `financial-targets` returned no rows. Defaults in `src/domain/financial-targets.ts` are configurable LY uplift rules, not evidence of a saved approved target. The schema has no target-effective history, seasonal/day-of-week applicability or warning bands. Applying today's default retrospectively would invent authority.
- `src/domain/bar-performance.ts` defines MX$17,000/day and MX$119,000/Monday–Sunday week. `docs/architecture.md` explicitly approves COMPLETE closed days below MX$17,000 as below target, with no tolerance.
- Published `std-bar-revenue-pace` v1, approved 2026-09-25, establishes finished-order Parrot net sales, current LIVE evidence, the general completed-day median/lower-quartile curve and a 20:00 CDMX checkpoint. Existing `bar-live-pace.ts` supplies ON_PACE / WATCH / AT_RISK / NOT_ESTABLISHED. No new bands, trading hours or provider requests are introduced.
- The existing daily Parrot source uses CDMX midnight. House operating-date boundaries and the Bar date are not silently interchanged.

## Metric coverage matrix

All rows apply to Apapacho `8335835769864192`; units and source descriptions remain unchanged. Today means the metric's existing source service date. Yesterday means the exact completed CDMX service date, never today's policy applied without dated authority.

| Period / KPI | Department / segment / basis | Applicable approved target / warning | Decision |
| --- | --- | --- | --- |
| Today overall occupancy | Rooms / property / Cloudbeds dashboard booked-unit occupancy | No saved, dated property target or warning | NEUTRAL |
| Today Guests in House | Front Desk / checked-in guest population | No magnitude-based performance rule | NEUTRAL; count is context |
| Today Arrivals | Front Desk / guest-level arrivals | No approved count or exception threshold for this KPI | NEUTRAL; no count-based score |
| Today Departures | Front Desk / guest-level departures | No approved count or exception threshold for this KPI | NEUTRAL; no count-based score |
| Today Dorm occupancy | Rooms / DORM / filtered Report 110 | No saved dated category target; open-day provisional | NEUTRAL |
| Today Dorm ABR | Rooms / DORM / filtered revenue per sold bed | No saved dated category target; open-day provisional | NEUTRAL |
| Today Dorm RevPAB (requested Dorm RevPAR) | Rooms / DORM / revenue per available dorm bed | No saved dated category target; preserve canonical RevPAB label | NEUTRAL |
| Today Private occupancy | Rooms / PRIVATE / filtered Report 110 | No saved dated category target; open-day provisional | NEUTRAL |
| Today Private ADR | Rooms / PRIVATE / filtered revenue per sold private room | No saved dated category target; open-day provisional | NEUTRAL |
| Today Private RevPAR | Rooms / PRIVATE / revenue per available private room | No saved dated category target; open-day provisional | NEUTRAL |
| Today Money Collected | Money / Accounting transaction-time gross collections | No compatible approved collections target or payments-due denominator | NEUTRAL; never collections / forecast |
| Today Expected Revenue | Rooms / forecast room revenue | No compatible dated room-revenue budget | NEUTRAL; House revenue budget is a different scope |
| Today Bar Sales | Bar / finished-order net sales / current CDMX Bar date | Existing published pace Standard v1; median and lower quartile; not assessed before 20:00 | GREEN / YELLOW / RED only for matched, complete LIVE daily/pulse evidence; otherwise NEUTRAL |
| Yesterday Dorm occupancy | Rooms / DORM / closed filtered Report 110 | No saved effective-dated category target/warning | NEUTRAL |
| Yesterday Dorm ABR | Rooms / DORM / closed filtered rate | Same missing authority | NEUTRAL |
| Yesterday Dorm RevPAB | Rooms / DORM / closed revenue per available bed | Same missing authority | NEUTRAL |
| Yesterday Private occupancy | Rooms / PRIVATE / closed filtered Report 110 | Same missing authority | NEUTRAL |
| Yesterday Private ADR | Rooms / PRIVATE / closed filtered rate | Same missing authority | NEUTRAL |
| Yesterday Private RevPAR | Rooms / PRIVATE / closed revenue per available room | Same missing authority | NEUTRAL |
| Yesterday Money Collected | Money / closed Accounting transaction-time collections | No compatible collections target | NEUTRAL |
| Yesterday Revenue | Money / closed Cloudbeds total revenue | No approved dated compatible budget; not House revenue or forecast | NEUTRAL |
| Yesterday Bar Sales | Bar / full closed-date Parrot net sales | MX$17,000/day; strict approved closed-day threshold, no yellow tolerance | GREEN at/above target, RED below, NEUTRAL for weak/date-incompatible evidence or dates before v1 |

Monthly/weekly Bar targets and revenue comparisons remain on their existing surfaces. No daily occupancy, ABR, ADR, RevPAB or RevPAR targets are derived from a monthly, blended or other-segment number. No seasonal or weekday target authority was found.

## Missing Control decisions

Effective-dated property and separate Dorm/Private targets; compatible collections and room-forecast budgets; warning bands and direction for each applicable measure. Operational counts require approved exception rules, not a high/low judgment. These gaps remain explicit; this draft does not create target storage or approval workflows.

## Integration boundary

The shared Overview page requires bounded KPI-display hunks. The daily Bar tile gains presentation-only assessment from the already loaded Bar pulse; its value, permission boundary, endpoint and 30-second cadence are preserved. Lane A ribbon, Lane B birthday logic, Lane D Calendar ownership and prior C503 history are untouched. CONTROL must reconcile concurrent shared-page hunks. The branch is deployment-disabled before publication. No merge or Production release is authorized.

## Initial candidate validation and limits

- Focused KPI/value/permission regression tests: **143 passed**. GREEN/YELLOW/RED/NEUTRAL, higher/lower directions, exact boundaries, missing or stale targets, source weakness, date/property/segment/unit mismatch, zero denominator for variance, Today/Yesterday isolation, the 20:00 checkpoint, rollover, serialization/readback, access revocation and unchanged source values are covered.
- Final complete candidate suite: **4,800 passed / 4 failed / 57 skipped**. Exact-base full suite: **4,706 passed / 5 failed / 57 skipped**. The four candidate failures also occur in the base: recurring Activity Standard upgrade; two Average Guest Spend Standard upgrade checks; October 20 Schedule removal. No candidate-only failure.
- The base had one additional original-uploader attribution failure; it did not reproduce in a bounded baseline recheck (15 passed, including the visual harness). The original failed full-run evidence is retained; this is not represented as an all-green baseline.
- Repository TypeScript: **36 identical inherited diagnostics, zero new**. Optimized application build and application type validation pass. Tests/e2e were temporarily excluded from the local build's type-check scope because of those inherited diagnostics; original `tsconfig.json` was restored exactly. No type-check bypass is committed.
- Browser evidence uses actual rendered Overview Today/Yesterday components and matching styles with isolated synthetic Owner facts, not copied Production data. Before/after desktop 1440×1000 and mobile 390×844 screenshots are retained. All 22 existing values and source descriptions compare exactly; neither width has horizontal overflow; status readback after reload matches.
- The baseline/candidate fixture fact files share SHA256 `ed3a26e9e8272bc050dc3f50a08e473f60912cea106692355208a36d9dc1114c`.
- **Operator Acceptance: NOT TESTED.** The synthetic read-only rendering does not establish a genuine employee's authenticated use. This draft makes no save action or new canonical record; no Production data was mutated. No hosted candidate or Production release is claimed.
- Current Bar assessment deliberately stays neutral unless both existing source projections are current, complete, same-property/date and describe the same exact net-sales amount. Before the approved checkpoint, zero is not red. A partial broader Bar projection or mismatched refresh leaves the tile neutral rather than borrowing a different amount's pace.
- Existing projection exposes the authoritative intraday state and median expected revenue, but not the numeric lower-quartile value. The assessment retains the approved curve's provenance and does not manufacture that number. Closed-day Bar has no approved yellow tolerance.

## C-OVERVIEW-KPI-01A — full-card visual revision

CONTROL supersedes the accent-only treatment in candidate `87f5b03b5a640fd8e04ea4747f99a95d26210bd2`. GREEN, YELLOW and RED now fill the complete KPI surface with controlled green (`#d8ebdb`), yellow (`#f4e5ae`) and red (`#f0d0ca`) tints. Main text remains `#171715`; assessed-card source/secondary text uses `#41443c`. Neutral cards retain the standard House OS background and no added edge. Existing textual status, source-quality warnings, typography and grid remain.

This is a **visual revision only**. The only runtime change from the previous candidate is `OverviewKpiStatus.module.css`. Assessment rules, targets, the 20:00 checkpoint, Today/Yesterday dates, provider polling, values and original source descriptions are byte-unchanged. The new test file and this documentation add evidence only.

Validation: 152 focused/regression checks passed, including all nine new surface/contrast checks. The exact previous candidate also rendered the same scenarios successfully (13 fixture checks). Number contrast exceeds 7:1 and source-text contrast exceeds 4.5:1 on each assessed fill. The optimized application build passed; original tsconfig was restored. Repository TypeScript retains the same 36 inherited diagnostics with no new diagnostics.

Desktop 1440×1000 and mobile 390×844 before/after viewport screenshots show actual unchanged Bar-rule assessments for GREEN, YELLOW, RED and a stale NEUTRAL scenario, clearly labelled synthetic and separate from the 22 Overview KPIs. Browser computed styles confirm full-card fills, standard neutral surfaces, unchanged values/source text/statuses for all 22 KPIs, no horizontal overflow and identical readback after refresh. Full-page screenshot capture timed out; the requested desktop/mobile viewport captures succeeded. This does not change the implementation or imply an application failure.

Operator Acceptance remains **NOT TESTED**. PR #256 remains a guarded draft. No merge, deployment, Production data write or change to other lanes is authorized or performed. The inherited full-suite/type gate failures recorded above remain visible; this revision does not waive them.
