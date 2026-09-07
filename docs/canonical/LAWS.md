# 2. Architectural laws

These are technical acceptance rules derived from the established House OS intent. Their implementation status belongs in the variance register. A law being written here does not mean it is already enforced everywhere.

| Law | Required behavior | Forbidden shortcut | Representative proof |
|---|---|---|---|
| L01 — Authority is explicit | Authenticate the person, resolve current individual grants, check action and property/object | Treat login, page visibility or a display role as write authority | Anonymous, restricted-role, wrong-property route tests before upstream reads |
| L02 — Read never implies write | View grants expose only their intended read capability | USER_VIEW becoming USER_ADMIN or SHIFT_EXECUTION | Compatibility and administration regression tests |
| L03 — Commands own transitions | The server derives status, actor, clock and permitted next action from current state | Whole-client snapshots manufacturing verification, evidence or history | Reject forged status, actor, metadata and deletion through shared PUT |
| L04 — Omission is not deletion | Partial projections preserve fields absent from the caller's view | Replacing a shared document with a restricted projection | Retained guest/task/history tests for partial writes |
| L05 — Facts carry provenance | Values identify source, property, observation time and confidence/freshness | Filling missing data with zero, seed figures or invented estimates | Missing-source and legacy-schema cases, contextual UI review |
| L06 — Physical truth is scoped | Readiness belongs to one physical unit and valid cycle | Moving READY with a guest or interpreting occupied as cleanable | Reassignment/repeated-move/source-order and occupied-work guards |
| L07 — Evidence is bound | Proof belongs to the current task/cycle, authorized uploader and evidence policy | A pasted ID, forged MIME, stale proof or edited submitter metadata | Positive and negative media tests; authenticated upload registry |
| L08 — Verification is not submission | Published criteria and required independent actor must be satisfied | Self-verification disguised by a changed name; direct OPEN→VERIFIED | Stable-ID command and Maintenance tests |
| L09 — History and clocks survive refresh | Preserve Requirement identity, origin and approved history | Upsert changing permanent ID; reassignment resetting age | Managed-store trigger and concurrency tests; lifecycle tests |
| L10 — Concurrency cannot silently lose work | CAS checks include initial creation and every retry re-reads current state | SELECT FOR UPDATE assumed to lock an absent row | Two simultaneous revision-zero writes: exactly one succeeds |
| L11 — Unknown remains unknown | Incomplete assignments, unavailable sources and invalid deadlines remain explicit | A capacity-risk signal labeled confirmed overbooking; future deadline escalated as overdue | Negative capacity, deadline and observation-order tests |
| L12 — Intervention is bounded | Retain causes; choose highest permitted level; Owner only from explicit published authority | Time alone creating Owner escalation; acknowledgement closing work | Unified intervention tests and per-source provenance |
| L13 — Modes do not fake accountability | Non-LIVE consequences are observational; security still applies | Development fixture data becoming staff performance history | Mode and rollover tests; no production fixture route |
| L14 — Integration writes need a separate mandate | Read adapters do not mutate the PMS/POS/payment source | Automatic charge, cancel, refund or relocation from an alert | Adapter/API inspection and no-mutation contract tests |
| L15 — UI is a projection, not a second truth owner | Rehydrate by current account; commit only explicit authorized mutations | Offline/stale cache replay or a failed write labeled saved | Identity-scoped client state and rejection/reload tests |
| L16 — Green means tested, not complete | Tie each result to commit, environment, named scenario and limits | Calling five browser tests full validation of every operating loop | QA evidence ledger and explicit uncovered scenarios |
| L17 — Configuration does not forge approval | Retain source, version, approver and applicability for policy | A source file named PUBLISHED treated as business sign-off | Decision register, successor versions and approval provenance |
| L18 — Learning does not rewrite facts | Use retained, permissioned observations to test associations | Presenting correlations/predictions as causation or historical certainty | Separate measured, derived and predicted fields |

## Enforcement priority

First prevent unauthorized exposure and mutation. Then protect identity, persistence, clocks, evidence and source interpretation. Then improve projection fidelity, module usability and visual consistency. Refactoring solely to make files look uniform is not a reason to delay a demonstrated safety correction.

## Exceptions

Any intentional exception needs an ID, scope, justification, risk owner, compensating control and review/expiry point. A legacy compatibility layer must describe what it preserves and what it cannot prove. It may normalize a missing collection for software compatibility; it may not invent a measured room condition or a human approval.
