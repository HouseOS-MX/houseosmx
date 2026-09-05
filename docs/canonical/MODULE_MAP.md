# 4. Modules, intelligence, interfaces and integrations

## Surface contracts

A module is a focused projection and command surface over shared domain capabilities—not a separate source of truth. Each must state its primary question, what can be changed, who may change it, the source/freshness of its facts and the conditions for closure.

| Surface / route | Primary question | Main authority and commands | Acceptance focus / remaining gap |
|---|---|---|---|
| House Overview `/operations/overview` | What matters about the house today, compared with yesterday? | Canonical PMS and House projections | Essentials only; today/yesterday semantics; no House Rhythm, drinks-sold or rooms-ready detail imposed on the overview |
| Living House `/operations/rooms`, map/detail | What is true of each physical space and bed? | Source mapping, occupancy, defects, work/readiness | A manual room label cannot replace bed-level verified release; unknown must remain visible |
| Housekeeping `/operations/housekeeping` | What can I safely work on, in what order? | Turnover and condition commands, published assignments | Occupancy/late-checkout holds, exact bed, current cycle, independent acceptance |
| Shift Execution / Front Desk `/app` | What does my role need to do now? | Current user, roster, tasks, Front Desk domain routes | Action permissions, evidence, meaningful task progression, truthful save feedback |
| Handover `/operations/handover` | What must the next shift inherit and accept? | Handover commands and linked obligations | No copied duplicate ownership; clocks/history survive |
| Command Center `/operations` | What needs intervention or a decision? | `control-engine.ts`, canonical Requirement queue | One escalation result with retained causes; bounded lists disclose limits |
| Deeper House `/operations/automation`, Requirement detail | Why does this obligation exist and what governs it? | Requirement/Standard policy snapshot and history | Same identity and evidence across surfaces; specific object/property authorization |
| Guest Care `/operations/guest-care` | What promise or recovery remains unresolved? | Guest-case service, explicit follow-up | Repair and guest recovery separate; no inferred recovered state |
| Guest Intelligence `/operations/guest-intelligence` | What confirmed context can improve the stay? | PMS profile/DOB and permitted guest-moment records | Missing DOB, duplicate profiles, private notes, recognition without fabrication |
| Event Command `/operations/events`, detail | Can this specific guest promise be delivered? | Published calendar instance, plan and per-event read model | Readiness dependencies, owner, contingencies, execution and close are distinct |
| Bar `/operations/bar`, inventory | How is the bar performing and what needs action? | Parrot and permitted inventory/standards | Sales versus consumed-drink meaning, source freshness, period totals and stock lineage |
| Financial Health `/owner`, history | How is the business performing over the relevant period? | Financial source adapters and period models | Missing expense/liability inputs, P&L completeness, exports and tenant boundaries |
| Financial Pulse `/operations/cloudbeds/finance` | What is today's financial position? | Accounting and day-specific context | Most-specific permission, actual accounting period, no missing-as-zero |
| Money Control `/operations/money` | Where is money, who holds it and what is unresolved? | Requests, approvals, cash custody and variance | Stage-specific rights; no direct paid/verified snapshots; not yet double-entry accounting |
| Standards / Audits `/operations/standards`, Tools builders | What condition is required and how is it proved? | Approved version, criteria, evidence and verifier policy | No in-place rewrite of published policy; source approval provenance |
| Audit Trail `/operations/audit` | What happened, by whom and why? | Server-owned event history | Durable event propagation, pagination and redaction; client notes are not proof |
| Tools `/tools/*` | What configuration makes the operation executable? | People, schedule, calendar, Standard/checklist builders | Page grant is not field-write authority; capabilities/certifications are privileged |
| Capacity `/operations/capacity` | Which future inventory conflict is provable, and what remains owed? | Source proof, retained capacity cycle, explicit resolution and verification | Confirmed excess versus risk; fresh clearance; no automatic guest/PMS mutation |

“16 module passes” is a completion sequence, not a claim there are exactly sixteen routes or sixteen isolated applications. Capacity, Deeper House and Front Desk are additional lenses on the shared operating model.

## Three S

**Senses observe. Signals indicate meaning. Standards define what should be true.** These interact, but one is not a renamed version of another. A sensor measurement needs device identity, location, time, units, confidence and privacy limits. A Signal needs source evidence, relevance, status and evolution/expiry rules. A Standard needs a version, authority, applicability, outcome, evidence, verification and permitted intervention.

The repository contains Three S data models and read surfaces. The live metadata inspection found populated Standards/Signals tables but no Sense observations/devices at that instant. Therefore “music correlations will improve bar performance” remains an intended learning use case, not demonstrated production capability or ROI.

No Signal should become a permanent management approval backlog merely because it once existed. Conversely, an unfulfilled Requirement should not expire as casually as a stale weather or music observation.

## Events and Daily Brief

Programming events have a guest promise, date/time, location, accountable owner, dependencies, contingencies and closing conditions. Publication is different from readiness; readiness is different from successful delivery. Per-event command pages must reference the actual instance rather than a global event template.

The Daily Brief is an attention instrument, not a report dump. Show the few source-backed facts, material exceptions and owned actions relevant to the operating day. Preserve provenance and expose partial/unavailable inputs. Publishing a dated brief creates a historical snapshot; it does not replace a live queue or authorize new work by itself.

## Design-system contract

The user's direction is a restrained operating control panel, influenced by Braun/Teenage Engineering and operational command rooms, with clear typography, useful iconography, deliberate white space and information—not decorative photos pretending to be product screens.

The implementation currently combines global legacy `*311.css` styles, CSS Modules, inline styling and local tokens. This is not a consistently applied token system. Do not declare the design system complete because a root variable file exists.

The completion pass should establish semantic tokens for background/surface/text/border, typography, spacing, density, status, focus, disabled state and responsive behavior. A semantic warning color should carry the same meaning across Front Desk, Housekeeping and Owner views. Mobile and desktop may compose information differently, but cannot disagree on source status, permissions, current owner, unit identity or action result.

Every action needs pending, accepted, rejected/conflict and unavailable states. Save success follows the server response. Keyboard/focus order, contrast, touch target, responsive overflow and screen-reader labeling are acceptance cases, not implied by visual polish. An icon supplements a label; a color alone does not convey the operating condition.

Do not redesign all modules while security and data-integrity corrections are unproven. Record local token/layout drift and fix it against the canonical component vocabulary during the module pass.

## Integration inventory

| Integration | As-built evidence | Current rule / limitation |
|---|---|---|
| Cloudbeds PMS | Reservation, stay/assignment, catalog, guest context and operational adapters | Read-only consequence logic; source freshness and mapping confidence; no automatic status/capacity mutation |
| Cloudbeds Accounting | Collection/finance/closing expectation paths | Reconcile exact period and actual source field; source value is not a user-entered expectation |
| Parrot | Read adapters, reporting and persisted orders/items/sync history | Connection exists in the observed database; completeness, coverage and financial/consumption semantics still need module acceptance |
| Supabase/PostgreSQL | Shared runtime, users/sessions, Requirements, events, intelligence schema | Service-role server boundary; active store differs from initial schema scaffold |
| SQLite | Local development/browser-test store | Must not be used silently by a hosted instance; not proof of managed-store concurrency |
| Vercel | Deployment status tied to commits | Build success does not prove post-deployment behavior; preview environment must not reuse production mutation credentials |
| Diamo | Named architectural integration | Production access and verified data are not established by this audit; display unavailable rather than manufactured pricing intelligence |
| Whistle/webhooks | Repository webhook/intake routes | Verify authentication/replay, source linkage, idempotency and credential configuration separately before asserting full operational coverage |
| Weather/music/device sources | Weather client and Sense/music interfaces/schema | Clearly separate public context, physical sensor observation and future correlation; privacy/retention remain explicit |
| Atlas assistant | Private access/thread/tool boundary in repository | Advisory/authorized tools only; conversation is not a permanent source of operational fact or business approval |

## Example: birthday identification without a new isolated feature

First resolve which authoritative guest profile/date-of-birth is available and whether the stay overlaps the birthday in the property's timezone. Keep missing/ambiguous DOB as unknown. Deduplicate the guest/moment identity without guessing repeated guests from a display name.

Then decide whether the condition is informational or a published Standard creates preparation work. Link any Requirement to the exact stay/moment, owner, agreed response and evidence. Surface only appropriate information in Guest Intelligence and Daily Brief. A staff member records what was actually done; the system does not manufacture a celebration, preference or recovered guest.

Finally test source loss, date boundaries, duplicate guest profiles, changed stay, cross-device execution, permission leakage and history retention. This is the pattern for future features: shared architecture first, interface second.
