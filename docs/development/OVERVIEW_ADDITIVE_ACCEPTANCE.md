# Additive Overview acceptance register

Baseline: Production `houseosmx.vercel.app`, application SHA `d9df11efe642ed95a35abb9bfd8171da190f2293`, Vercel deployment `dpl_7SpKNaP7xxmfuk6km4LPKnVHmkxS`, Supabase `ovpcjlrafcvqiholopfd`.

The Production Overview is the functional baseline. `house_os_full_overview_v3.html` is a visual placement reference only; none of its sample amounts, names, alerts, rooms, or calculations are evidence.

| Existing item | Baseline location | Canonical source / freshness | Action or destination | Permission | Responsive behavior | Candidate result |
| --- | --- | --- | --- | --- | --- | --- |
| House State label, explanation, reasons | First card | House OS exceptions, maintenance, event preflight, Cloudbeds work and PMS; live/unknown stated | Supporting source cards and existing links | `HOUSE_OVERVIEW_VIEW` plus source-route checks | Full-width on small screens | Preserved in place |
| House control score and ECG pulse | House State header | Same House State control inputs; 60-second Cloudbeds/work refresh | Tooltip inspection | Overview access | Inline, stacks on mobile | Preserved; pause control and state-responsive accessibility added |
| Guest Experience pulse | Inside House State | Three S Guest Experience signals and fixed reputation snapshot | Read-only | `HOUSE_OVERVIEW_VIEW` server-side | Existing component unchanged | Preserved unchanged |
| Today context | Beside House State | CDMX date, Open-Meteo, Cloudbeds turnover and birthday data; 60-second operational refresh | Birthday cake opens DOB-gap detail | Overview plus guest-source route checks | Stacks; no content removed | Preserved unchanged |
| Existing DOB cake | Birthday cell in Today context | Cloudbeds in-house DOB coverage | Opens current DOB-gap dialog | Cloudbeds guest-intelligence permissions | Existing positioning and dialog unchanged | Preserved exactly; component unmodified |
| Birthday facts and planning context | Today context / cake bridge | Cloudbeds guest profiles and reservation party facts | DOB detail | Guest source permission | Existing mobile behavior unchanged | Preserved unchanged |
| Today Activity and Event | Orange card | Published House Calendar and event-plan state | House Calendar | `TOOLS_CALENDAR` at destination | Full width at tablet | Preserved unchanged |
| House Coverage | Full-width after context/event | Published schedule and current clock | Schedule | `HOUSE_COVERAGE_VIEW`; route protects Schedule | Cells collapse 3/2/1 columns | Preserved; Apapacho area responsibility is separately labeled from attendance |
| Guest countries | Below coverage | Cloudbeds guest profiles; missing origin stays unknown | Existing unknown-origin bridge | Guest-intelligence source permissions | Existing metric grid collapse | Preserved and moved only by additive panels beneath Coverage |
| Today operating facts | Lower page | Live Cloudbeds PMS | Existing source links | Overview/source permissions | Existing metric grid collapse | Preserved unchanged |
| Today financial facts | Today card | Cloudbeds DFR, Accounting and forecast | Money | Financial source/destination permissions | Existing metric grid collapse | Preserved unchanged |
| Yesterday facts | Below Today | Closed Cloudbeds DFR/Accounting and Parrot closed-day source | Existing source links | Source permissions | Full width | Preserved unchanged |
| House map, room/bed readiness and blocks | Lower page | Cloudbeds occupancy/blocks plus House OS turnover and verification | Living House | `HOUSE_MAP_VIEW` / destination route | Four floors collapse to 2 then 1 column | Preserved unchanged |
| Map legend, warnings and source footer | House map / page footer | Same source states | Rooms, Housekeeping, Events, Maintenance, Money | Destination routes retain checks | Wraps on mobile | Preserved unchanged |
| Navigation and mobile navigation | Global shell | Route registry | Existing module destinations | Route permissions | Mobile nav unchanged | Preserved unchanged |

## Additions

- House Coverage now sits directly above Bed Revenue Pulse.
- Bed Revenue Pulse uses Cloudbeds Daily Financial `roomRevenue` only. Today is selected-service-date and provisional; month total is direct DFR month-to-date; week trend uses retained selected-date facts. No lodging pace is asserted.
- Bar Pulse reuses the canonical Parrot weekly/live state, accepted live-pace model, MX$17,000 daily reference, MX$119,000 weekly target, archive eligibility, and source-state distinctions.
- Management Attention is a projection of existing Overview reasons plus one derived Bar discount review. It creates no Requirement or obligation record.
- Discount review is week to date and uses finished-order `totalDiscounts / totalPrice`. It requires `totalPrice = net total + totalDiscounts`, complete matching coverage, nonnegative values, and no truncation. Item discounts are not added, so they cannot be double counted.

The baseline has no separate overall `AT_RISK` House State category: the existing overall states are clear, watch, critical, and incomplete. This candidate does not invent a new state or threshold. The ECG responds to those canonical states; individual at-risk room/event facts continue to contribute through the existing House State calculation.
