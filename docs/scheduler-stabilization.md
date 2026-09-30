# Scheduler stabilization — Michael's field feedback

Base: 114f006edbdd7030745dbc11a32d5ff676e22ee3. Production and House Physics are excluded.

## Proven causes

| Feedback | Evidence | Classification / treatment |
|---|---|---|
| Slow weekly construction / too many clicks | Every shift requires the editor; there are no reusable patterns. Excel timing has not been measured. | UX / WORKFLOW DEFECT: direct AM/PM creation, atomic previous-week copy, and selected-day copies. |
| Standard FD shifts | Historical staffing reference contains 07–14 and 14–21, but neither is a creation control. | UX / WORKFLOW DEFECT: one-click presets after person/day selection. |
| Hidden warnings | Integrity details live in a narrow sidebar; rejected edits report only the first defect. | UX / WORKFLOW DEFECT: workspace blocker banner, live editor errors, full publish summary. |
| Overnight broken | Duration rejects end <= start; moving past midnight creates invalid 24:00; overlap grouping uses person + start date. | PRODUCT DEFECT: one shift, explicit following endDate, clipped calendar placement and absolute calendar-minute overlap checks. |
| Publish bypass | Changing publication metadata alone does not validate unchanged shifts. | PRODUCT DEFECT: server and client run the same complete-week gate, including adjacent-week overlaps. |
| Minimum coverage absent | No authoritative roster coverage or labor-hour/rest policy exists in source configuration or Preview's published Standards. A historical roster is not a policy. | MISSING BUSINESS STANDARD: governed configuration point plus visible policy warning; no staffing numbers invented. |
| Multiple shifts/day | Existing code intentionally allows non-overlapping shifts. | Allowed behavior, not a proven product defect. Overlaps remain hard blockers. Numeric hours/rest/split restrictions need an approved policy. |
| Tanya-only Maintenance | OBSERVED in isolated Preview revision 293: Tanya has Front Desk / Activities only. One active pre-existing synthetic profile has Maintenance; one inactive audit profile also has Maintenance. Department tabs omitted Maintenance. No property-specific roster query or per-person permission filter exists in this scheduler. | The reported Tanya-only state is not reproduced in Preview. Expose Maintenance view; MASTER DATA REQUIRED from the actual roster owner. No fake employees or real employee edits. Production was not queried. |

## Time and persistence contract

Dates and clocks are property wall times (America/Mexico_City), not UTC shift timestamps. UTC calendar arithmetic avoids browser-zone drift. Earlier end clocks mean the following date; equal clocks are invalid rather than inferred as 24 hours. New writes retain one assignment ID and explicit endDate. Legacy records without endDate stay readable. Impossible explicit end dates are rejected.

Published reporting, Front Desk / Housekeeping coverage, room staffing hours and Daily Brief projections include overnight carry-in. Hours are apportioned across calendar dates; a carry-in can be edited in its source week. Copy operations use a single canonical shared-document commit and fail wholly on any invalid destination. Existing revision conflict and permission checks remain authoritative.

## Coverage decisions required from Mario

Populate only approved rules in src/config/operations/schedule-coverage.ts. Both publish validators consume this configuration. It checks distinct eligible people throughout each interval, including midnight and gaps, and supports an exact required position plus BLOCKER or WARNING severity. It does not modify the Standards architecture.

| Department | Days / daypart to define | Minimum people | Required position | Severity |
|---|---|---|---|---|
| Front Desk | AM 07:00–14:00 / PM 14:00–21:00; applicable weekdays | Mario to decide | Mario to decide | Mario to decide |
| Bar | Approved operating windows / weekdays | Mario to decide | Mario to decide | Mario to decide |
| Maintenance | Approved service windows / weekdays | Mario to decide | Mario to decide | Mario to decide |
| Housekeeping | Approved cleaning / inspection windows / weekdays | Mario to decide | Mario to decide | Mario to decide |
| Night | Approved overnight windows / weekdays | Mario to decide | Mario to decide | Mario to decide |

Separately confirm actual active Maintenance staff and their canonical People IDs / function assignments. Daily-hours, minimum-rest and split-shift policy remain undefined.

## Workflow benchmark definition

Use 14 assignments: one AM and one PM per day for a full Front Desk week, retaining a selected staff member across their recurring pattern. Count discrete actions that change a control or submit (not keystrokes). Time the operator run separately from server latency.

RECONSTRUCTED from the baseline editor: Add + day selection + person selection + start edit + end edit + Save = 6 actions and 1 dialog per shift, 84 actions / 14 dialogs. Location and position defaults are already valid. Repeating next week requires the same construction.

RECONSTRUCTED from the new controls: staff/day selection + preset = at most 3 actions per shift, 42 actions / 0 dialogs; retaining selections reduces this further. Repeating a completed week needs Next + Copy previous week = 2 actions / 0 dialogs (1 copy commit for all 14 rows). Selecting days in one shift's editor offers a smaller pattern copy.

These counts are a reproducible workflow comparison, not an invented Excel or human timing. No claim of measured Excel parity is justified without Michael's timed comparison.

## Certification

Scheduler/domain/API and UI tests cover presets, overnight examples, calendar/hour placement, carry-in editing, adjacent-week overlaps, touching split shifts, canonical identity, atomic copies, persistent rejected-change feedback, publish bypass, empty-week gating, supplied coverage policy and permissions. Local production build passes. Standalone TypeScript comparison finds the same 40 baseline test errors, with no new errors. The full regression's 48 optional local PostgreSQL materialization tests are outside the scheduler change and skipped without their database service.

Operator acceptance is separate: SEE → ACT → FEEDBACK → FIND → REFRESH → FIND AGAIN → OTHER AUTHORIZED ROLE. It must use the verified isolated Preview deployment; automated certification alone does not establish operator acceptance.
