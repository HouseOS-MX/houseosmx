# C-KPI-THRESHOLDS-01 — Owner display bands

Authority: Owner approval supplied through HOUSE OS CONTROL, October 23, 2026, command C-KPI-THRESHOLDS-01. Draft PR only. These are current display comparisons, not financial budgets, stored targets or retroactive historical approvals. Earlier C-OVERVIEW-KPI-01 documentation describes the previous authority and remains historical.

| Metric | Canonical basis | Green | Yellow, inclusive | Red |
| --- | --- | --- | --- | --- |
| Overall occupancy | Existing Cloudbeds dashboard booked-unit percentage | >90% | 80–90% | <80% |
| Dorm occupancy | Filtered Report 110 Dorm occupancy | >90% | 80–90% | <80% |
| Dorm ABR | Filtered Dorm rate per sold bed | >MX$300 | MX$250–300 | <MX$250 |
| Dorm RevPAB | Same canonical Dorm revenue / available dorm beds | >MX$300 | MX$250–300 | <MX$250 |
| Private occupancy | Filtered Report 110 Private occupancy | >90% | 80–90% | <80% |
| Private ADR | Filtered Private rate per sold room | >MX$1,500 | MX$1,100–1,500 | <MX$1,100 |
| Private RevPAR | Same canonical Private revenue / available private rooms | >MX$1,400 | MX$1,200–1,400 | <MX$1,200 |

Classification uses numeric canonical facts, never formatted strings. Yield comparisons use the same revenue/capacity quotient before display rounding; the existing displayed two-decimal yield is unchanged. No alternate denominator or blended rate is used. Source-normalized ABR/ADR precision remains the precision supplied by the canonical model.

Today requires the current CDMX calendar date, current/live complete source evidence, a source timestamp on that date and not in the future, and open/provisional service state. PROVISIONAL and all original source descriptions remain visible. Overall occupancy additionally requires non-estimated dashboard evidence and valid booked/available counts. Yesterday requires the actual previous CDMX date, closed evidence, and source capture after the service date closed. Both periods show the current policy's actual approval date, 2026-10-23; no historical policy or published record is rewritten.

Wrong property, schema, report, currency, date, coverage, stale/failed refresh, source issues, contradictory service state, missing/nonfinite/negative value or impossible percentage remain neutral with a reason. The category adapter requires the complete one-day canonical Report 110 projection. An otherwise partial projection is conservatively neutral.

The existing 22 positions remain: Today 13 (overall occupancy; three contextual counts; six category metrics; Money collected; Expected revenue; Bar sales today), Yesterday nine (six category metrics; Money collected; Revenue; Bar sales). There is no existing Yesterday overall-occupancy card, and this command adds no position. Its shared band is tested for closed evidence, but only existing positions are rendered.

Money collected (both periods), Expected revenue, Revenue and contextual guest/arrival/departure counts remain neutral. Existing completed-day Bar MX$17,000 target and 20:00 CDMX matching-evidence pace rules are unchanged. Full-card CSS, colors, grid, values, sources, polling, permissions, provider/server code, birthday candle, country ribbon and Calendar/EventPlan are unchanged.

## Coverage

For each of seven metrics, `overview-kpi-thresholds.test.tsx` covers green; exact upper yellow; middle yellow; exact lower yellow; red (both periods); null/undefined/NaN/infinity/string/negative; stale, last-confirmed, unavailable, incomplete, missing/invalid timestamp and mismatched date; Today provisional; Yesterday closed versus open; source timestamp and rollover contradictions; serialized fact readback; truthful rendered approval/band text. Adapter cases cover exact canonical units, pre-display-rounding yield, overall 97.44%, impossible percentages, property/currency/report/schema/coverage/issues/service-state/date incompatibility and failed refresh. Page tests cover preserved values/sources, all 22 cards, neutral financial/context cards and estimated occupancy denial. Existing Bar, value and full-surface contrast tests remain in the focused group.

Browser evidence renders the actual Overview components using isolated synthetic Owner fixtures at 1440px and 390px, compared with exact release 997c88794098a50ecc3ded4259d6c39ed3e98f55. A separately labelled synthetic gallery shows all four accommodation states. It is a test harness, not an added dashboard section. Browser technical acceptance is not genuine Production operator acceptance. No Preview/Production deployment or operational write is authorized.
