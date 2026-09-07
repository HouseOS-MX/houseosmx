# Architecture Variance Register

Baseline `303b74492d7805d602977c2b8f2dfe3a66912fae`. **32 findings; all statuses distinguish candidate correction from deployment.**

P0: unauthorized exposure/privilege or direct governed-state forgery. P1: material integrity, authority, persistence or release barrier. P2: bounded product/design/coverage debt. Severity is a triage judgment based on observed code paths, not a CVSS score or a claim of exploitation.

| ID | Priority | Finding | Status | Owner |
|---|---|---|---|---|
| [AV-001](#av-001) | P0 | Missing or insufficient API authorization | CANDIDATE | Technical lead |
| [AV-002](#av-002) | P0 | Read capability expanded into admin/execution | CANDIDATE | Technical lead |
| [AV-003](#av-003) | P0 | Generic shared snapshots forged governed outcomes | CANDIDATE | Technical lead |
| [AV-004](#av-004) | P1 | Tools document was broader than its individual action rights | CANDIDATE | Technical lead |
| [AV-005](#av-005) | P1 | Evidence metadata and response content were insufficiently bound | CANDIDATE_WITH_RESIDUAL | Technical lead |
| [AV-006](#av-006) | P1 | Concurrent first writes can silently overwrite each other | MIGRATION_CANDIDATE | Technical lead |
| [AV-007](#av-007) | P1 | Requirement upsert can replace permanent identity | MIGRATION_CANDIDATE | Technical lead |
| [AV-008](#av-008) | P1 | Client projection could become a write/replay path | CANDIDATE_WITH_RESIDUAL | Technical lead |
| [AV-009](#av-009) | P1 | Future deadline could trigger zero-minute overdue escalation | CANDIDATE_WITH_RESIDUAL | Technical lead |
| [AV-010](#av-010) | P1 | Repeated or out-of-order room moves were misclassified | CANDIDATE_WITH_RESIDUAL | Technical lead |
| [AV-011](#av-011) | P1 | Historical room move could present an occupied unit as released | CANDIDATE_WITH_RESIDUAL | Technical lead |
| [AV-012](#av-012) | P1 | Arrival and turnover matched at room rather than physical bed | CANDIDATE_WITH_RESIDUAL | Technical lead |
| [AV-013](#av-013) | P1 | Green browser tests exercised bypasses and only five scenarios | CANDIDATE | Technical lead |
| [AV-014](#av-014) | P1 | PIN authentication lacked persistent throttling and safe first-account guard | CANDIDATE_WITH_RESIDUAL | Technical lead |
| [AV-015](#av-015) | P1 | Operational state and durable event history can diverge | OPEN | Technical lead |
| [AV-016](#av-016) | P1 | Shared scopes and policy imports are property-coupled | OPEN | Technical lead |
| [AV-017](#av-017) | P1 | Some responses and evidence access remain too broad | OPEN | Technical lead |
| [AV-018](#av-018) | P1 | Manual READY labels can override verified-readiness meaning | OPEN_DECISION | Operations + technical lead |
| [AV-019](#av-019) | P1 | Bounded movement history and date-unit identity can lose live demand | OPEN | Technical lead |
| [AV-020](#av-020) | P1 | Some clocks start before successful work; deadline producers remain ambiguous | OPEN | Technical lead |
| [AV-021](#av-021) | P1 | Money snapshots could jump stages; non-zero closing resolution lacks approved path | CANDIDATE_WITH_OPEN_POLICY | Finance + technical lead |
| [AV-022](#av-022) | P1 | Published code is not evidence of original operating approval | OPEN_DECISION | Owner + Operations |
| [AV-023](#av-023) | P1 | Protected exact-head release and restore readiness were not proven | OPEN | Technical/release owner |
| [AV-024](#av-024) | P2 | Some UI save feedback can precede accepted server state | OPEN | Technical lead |
| [AV-025](#av-025) | P2 | Tokens, inline styles and legacy CSS are not consistently governed | DEFERRED_MODULE_PASS | Technical lead |
| [AV-026](#av-026) | P2 | Bounded queries and request-driven reconciliation limit completeness | OPEN | Technical lead |
| [AV-027](#av-027) | P2 | Initial architecture and checklist diverged from active implementation | CANDIDATE | Technical lead |
| [AV-028](#av-028) | P1 | Vulnerable dependencies and a post-build test install changed the tested tree | CANDIDATE | Technical lead |
| [AV-029](#av-029) | P2 | Deployed schema/migration lineage needs reconciliation | OPEN | Technical lead |
| [AV-030](#av-030) | P2 | Senses maturity and ROI are not demonstrated | OPEN | Product + Operations |
| [AV-031](#av-031) | P1 | Concurrent account administration can evade sequential safeguards | OPEN | Technical lead |
| [AV-032](#av-032) | P2 | Some shared scopes and legacy client methods no longer match canonical APIs | OPEN | Technical lead |

## AV-001

**Missing or insufficient API authorization** · P0 · Authorization defect

**Baseline observation.** Revenue Opportunities had no actor check; selected PMS/POS routes checked session presence without action/property grants.

**Candidate action / next step.** Add one server authorization helper before source reads; apply it to identified routes; test denial without upstream invocation.

**Proof and limits.** tests/audit/api-boundaries.test.ts; e2e/zz-audit-access.spec.mjs

**Status:** CANDIDATE. **Owner:** Technical lead.

**Source:** `src/app/api/revenue/opportunities/route.ts`, `src/app/api/integrations/cloudbeds/today/route.ts`, `src/app/api/integrations/parrot/health/route.ts`.

## AV-002

**Read capability expanded into admin/execution** · P0 · Privilege escalation

**Baseline observation.** Permission compatibility mapped USER_VIEW-family grants to USER_ADMIN and synthesized SHIFT_EXECUTION from view capabilities.

**Candidate action / next step.** Remove read-to-write implication; validate effective user grants/properties including implicit Owner role, ALL arrays and superior-account reset.

**Proof and limits.** Six-defect baseline reproduction; tests/audit/architecture-boundaries.test.ts; admin-authority.test.ts

**Status:** CANDIDATE. **Owner:** Technical lead.

**Source:** `src/config/access/permission-compat.ts`, `src/app/api/auth/users/route.ts`, `src/server/admin-safety.ts`.

## AV-003

**Generic shared snapshots forged governed outcomes** · P0 · Data-integrity / authority defect

**Baseline observation.** Privileged shared House writes could manufacture task VERIFIED status and evidence; canonical scopes protected status but not every metadata/deletion path.

**Candidate action / next step.** Protect canonical scopes/fields; add authenticated task commands; migrate browser tests away from snapshot forgery.

**Proof and limits.** Baseline failing reproducer; task-authority and snapshot tests; revised canonical browser scenario

**Status:** CANDIDATE. **Owner:** Technical lead.

**Source:** `src/server/shared-state-policy.ts`, `src/app/api/shared/[scope]/route.ts`, `e2e/house-os.spec.mjs`.

## AV-004

**Tools document was broader than its individual action rights** · P1 · Authority / provenance defect

**Baseline observation.** Tools transport allowed broad document changes; published policy, people linkage and Maintenance state needed action-level boundaries.

**Candidate action / next step.** Field and stage checks; reject Person rewrites; retain published content/history; stamp independent Maintenance identities.

**Proof and limits.** tests/audit/snapshot-and-evidence.test.ts; money-and-provenance.test.ts; revised bathroom browser case

**Status:** CANDIDATE. **Owner:** Technical lead.

**Source:** `src/app/api/shared/[scope]/route.ts`, `src/domain/tools.ts`, `e2e/w35-condition.spec.mjs`.

## AV-005

**Evidence metadata and response content were insufficiently bound** · P1 · Evidence security / integrity

**Baseline observation.** Files/evidence strings could be treated as proof without a current task/property/uploader registry; content headers relied on insufficient trust.

**Candidate action / next step.** Register authenticated upload ownership, require current cycle, validate supported media signatures/size and use safe response headers.

**Proof and limits.** Positive PNG plus spoofed SVG/HTML tests; task evidence service tests

**Status:** CANDIDATE_WITH_RESIDUAL. **Owner:** Technical lead.

**Source:** `src/app/api/evidence/route.ts`, `src/server/evidence-store.ts`.

## AV-006

**Concurrent first writes can silently overwrite each other** · P1 · Persistence race

**Baseline observation.** Live SQL function SELECT FOR UPDATE locks an existing document only; two missing-row creators can both reach upsert at revision one.

**Candidate action / next step.** Candidate migration 0017 serializes scope before revision check. Not applied to production.

**Proof and limits.** Read-only live function inspection; disposable PostgreSQL concurrency test

**Status:** MIGRATION_CANDIDATE. **Owner:** Technical lead.

**Source:** `database/migrations/0002_runtime_infrastructure.sql`, `src/server/house-store.ts`.

## AV-007

**Requirement upsert can replace permanent identity** · P1 · Identity / managed-local divergence

**Baseline observation.** Managed conflict update includes incoming id/created_at; local upsert preserves existing identity.

**Candidate action / next step.** Preserve managed id and origin time; reject immutable provenance rewrites; fetch detail by primary key rather than first 1000 rows.

**Proof and limits.** Candidate migration and isolated SQL identity assertions

**Status:** MIGRATION_CANDIDATE. **Owner:** Technical lead.

**Source:** `src/server/binding-store.ts`, `src/server/requirement-engine.ts`.

## AV-008

**Client projection could become a write/replay path** · P1 · Client authority / persistence

**Baseline observation.** State hooks coupled local updates, local storage and remote writes; stale account/state data could misrepresent authority and save state.

**Candidate action / next step.** Explicit commit-only writes; read-only canonical scopes; reset by identity; distinguish denial/conflict/offline; no silent offline replay.

**Proof and limits.** shared-client boundary tests; browser cross-device/denial scenarios; manual caller audit remains

**Status:** CANDIDATE_WITH_RESIDUAL. **Owner:** Technical lead.

**Source:** `src/lib/use-shared-state.ts`, `src/lib/use-cloudbeds-work-state.ts`, `src/components/AccessGate.tsx`.

## AV-009

**Future deadline could trigger zero-minute overdue escalation** · P1 · Clock defect

**Baseline observation.** Overdue duration clamped future time to zero, matching afterMinutes=0; bare/unzoned clocks also lacked sufficient context.

**Candidate action / next step.** Pure evaluator rejects future/ambiguous deadlines and preserves explicit source reason.

**Proof and limits.** tests/audit/architecture-boundaries.test.ts

**Status:** CANDIDATE_WITH_RESIDUAL. **Owner:** Technical lead.

**Source:** `src/server/requirement-engine.ts`.

## AV-010

**Repeated or out-of-order room moves were misclassified** · P1 · Source sequencing / identity

**Baseline observation.** A→B→A→B could lose the third move because event ID used only units/date; older snapshots could create reverse moves.

**Candidate action / next step.** Occurrence identity includes source observation; reject older/equal snapshot baselines; keep conservative unknown-gap behavior.

**Proof and limits.** Failing-before/passing-after repeated and reversed snapshot tests

**Status:** CANDIDATE_WITH_RESIDUAL. **Owner:** Technical lead.

**Source:** `src/domain/room-move.ts`.

## AV-011

**Historical room move could present an occupied unit as released** · P1 · Physical release defect

**Baseline observation.** Room-move turnover projected released=true; current occupied assignment was not a hard universal action guard.

**Candidate action / next step.** Use current in-house assignment occupancy, explicit OCCUPANCY_HOLD and server action block. Historical verified work is not rewritten merely because a new guest occupies the bed.

**Proof and limits.** Housekeeping/domain regression; dedicated full W3.6/W3.7 browser coverage still required

**Status:** CANDIDATE_WITH_RESIDUAL. **Owner:** Technical lead.

**Source:** `src/server/cloudbeds-operations.ts`, `src/app/api/housekeeping/work/route.ts`.

## AV-012

**Arrival and turnover matched at room rather than physical bed** · P1 · Cross-module identity

**Baseline observation.** Room-level coverage could suppress another bed readiness Requirement; alternate source references could lose arrival-risk linkage.

**Candidate action / next step.** Match exact Cloudbeds unit; use canonical cycle source ref; include late-checkout compressed window in unified control assessment.

**Proof and limits.** Domain/control source review and regression suite; broaden end-to-end source fixtures

**Status:** CANDIDATE_WITH_RESIDUAL. **Owner:** Technical lead.

**Source:** `src/server/requirement-engine.ts`, `src/server/control-engine.ts`, `src/server/room-move-requirements.ts`.

## AV-013

**Green browser tests exercised bypasses and only five scenarios** · P1 · Assurance gap

**Baseline observation.** Baseline browser tests directly wrote verified tasks/Maintenance and arbitrary evidence; previous full-loop closure language exceeded coverage.

**Candidate action / next step.** Replace shortcuts with actual actor-separated commands; add negative API/admin/browser cases; record evidence stages.

**Proof and limits.** Baseline logs:363 unit tests/5 browser scenarios; new QA document

**Status:** CANDIDATE. **Owner:** Technical lead.

**Source:** `e2e/house-os.spec.mjs`, `e2e/w35-condition.spec.mjs`, `playwright.config.mjs`.

## AV-014

**PIN authentication lacked persistent throttling and safe first-account guard** · P1 · Authentication assurance

**Baseline observation.** Small user-code/PIN space; inactive accounts must not permit rebootstrap; powerful resets need superior-account protections.

**Candidate action / next step.** Ten attempts per five minutes persistent guard; initial setup token on production; check all accounts; protect superior account changes.

**Proof and limits.** Unit/API authority tests; distributed budget depends on migration0017

**Status:** CANDIDATE_WITH_RESIDUAL. **Owner:** Technical lead.

**Source:** `src/app/api/auth/login/route.ts`, `src/app/api/auth/bootstrap/route.ts`, `src/app/api/auth/users/route.ts`.

## AV-015

**Operational state and durable event history can diverge** · P1 · Delivery / atomicity gap

**Baseline observation.** Multiple commands persist state and append audit/Requirement projections in separate steps; some catches hide failures.

**Candidate action / next step.** Task service makes local state/audit atomic and returns projection warnings, but full outbox/transaction design remains open.

**Proof and limits.** Code-path inspection; failure injection and retry delivery not yet comprehensive

**Status:** OPEN. **Owner:** Technical lead.

**Source:** `src/server/binding-store.ts`, `src/server/task-execution-service.ts`, `src/server/guest-case-service.ts`.

## AV-016

**Shared scopes and policy imports are property-coupled** · P1 · Multi-property architecture gap

**Baseline observation.** Initial architecture promises property isolation; active code uses global House/Tools and repeated Apapacho identifiers.

**Candidate action / next step.** Document single-property deployment honestly; design migration across scopes, actors, credentials, evidence, reports and caches before sharing runtime.

**Proof and limits.** Repository-wide inventory; read-only database scaffold inspection

**Status:** OPEN. **Owner:** Technical lead.

**Source:** `docs/architecture.md`, `src/server/house-store.ts`, `src/server/requirement-engine.ts`, `src/config/properties/apapacho.ts`.

## AV-017

**Some responses and evidence access remain too broad** · P1 · Object authorization / minimization

**Baseline observation.** Adding route authorization does not prove every DTO excludes unrelated guest/finance/staff data or enforces every evidence target.

**Candidate action / next step.** Perform capability/object-specific projections and two-user/two-property negative matrix; preserve deny-by-default behavior.

**Proof and limits.** Sensitive read routes/Tools/evidence source inspection; incomplete full matrix disclosed

**Status:** OPEN. **Owner:** Technical lead.

**Source:** `src/server/shared-state-policy.ts`, `src/app/api/evidence/route.ts`, `src/server/cloudbeds.ts`.

## AV-018

**Manual READY labels can override verified-readiness meaning** · P1 · Physical-truth conflict

**Baseline observation.** Room-control presentation can prefer manual READY over independent physical-bed release.

**Candidate action / next step.** Separate manual operating labels from VERIFIED READY; decide emergency override policy rather than silently authorizing release.

**Proof and limits.** FrontDesk/room map code review; no complete correction claimed

**Status:** OPEN_DECISION. **Owner:** Operations + technical lead.

**Source:** `src/components/FrontDeskCommand311.tsx`, `src/app/operations/rooms/page.tsx`.

## AV-019

**Bounded movement history and date-unit identity can lose live demand** · P1 · Retention / demand-cycle gap

**Baseline observation.** Room-move ledger slices300; same-day multiple physical cycles and old move precedence need more durable demand identity.

**Candidate action / next step.** Retain unresolved cycles independently of bounded observation history; validate repeated departure/move/return sequence before refactor.

**Proof and limits.** room-move.ts and Cloudbeds turnover projection review

**Status:** OPEN. **Owner:** Technical lead.

**Source:** `src/domain/room-move.ts`, `src/server/cloudbeds-operations.ts`, `src/server/room-move-store.ts`.

## AV-020

**Some clocks start before successful work; deadline producers remain ambiguous** · P1 · Lifecycle / clock consistency

**Baseline observation.** ACK/FIRST_ACTION can precede work transition; various producers emit Today,HH:mm or unzoned event dates.

**Candidate action / next step.** Align successful command with lifecycle clock transaction; derive zoned timestamps from authoritative operating-date context.

**Proof and limits.** Housekeeping route and Requirement candidate construction inspection

**Status:** OPEN. **Owner:** Technical lead.

**Source:** `src/app/api/housekeeping/work/route.ts`, `src/server/requirement-engine.ts`.

## AV-021

**Money snapshots could jump stages; non-zero closing resolution lacks approved path** · P1 · Financial authority / product gap

**Baseline observation.** Generic status writes could invent settled transactions. Guarding stages does not supply a complete financial ledger or approved variance waiver.

**Candidate action / next step.** Candidate restricts stages/amounts/deletion and exact cash reconciliation; retain unresolved non-zero closing until approved finance policy.

**Proof and limits.** tests/audit/money-and-provenance.test.ts; closing service gate

**Status:** CANDIDATE_WITH_OPEN_POLICY. **Owner:** Finance + technical lead.

**Source:** `src/components/HouseRuntime.tsx`, `src/server/shared-state-policy.ts`, `src/server/front-desk-closing.ts`.

## AV-022

**Published code is not evidence of original operating approval** · P1 · Policy provenance

**Baseline observation.** Full historical decision register not recovered; earlier implementation included physical criteria without a retrieved approval record.

**Candidate action / next step.** Retain existing policy without silently strengthening it; mark provenance and recover authoritative approval.

**Proof and limits.** Canonical Decision Register distinguishes established intent/repository contract/open

**Status:** OPEN_DECISION. **Owner:** Owner + Operations.

**Source:** `docs/house-os-pending-decisions.md`, `docs/development/W36_TURNOVER_VERIFIED_READY.md`.

## AV-023

**Protected exact-head release and restore readiness were not proven** · P1 · Deployment / rollback assurance

**Baseline observation.** Production branch metadata showed no branch protection; successful deployment can occur before browser acceptance.

**Candidate action / next step.** Require reviewed protected checks, isolated preview credentials, backup/restore and deployment smoke evidence; no automatic production merge in this audit.

**Proof and limits.** Baseline branch metadata and CI/Vercel chronology

**Status:** OPEN. **Owner:** Technical/release owner.

**Source:** `.github/workflows/ci.yml`, `vercel.json`.

## AV-024

**Some UI save feedback can precede accepted server state** · P2 · UI truth / feedback

**Baseline observation.** Callers may optimistically show Saved while transport rejects; stricter commands can expose previously hidden UI assumptions.

**Candidate action / next step.** Audit callers; await accepted result, show denied/conflict/unavailable explicitly; no silent pending replay.

**Proof and limits.** Shared hook and quick-action source review; full visual pass remains

**Status:** OPEN. **Owner:** Technical lead.

**Source:** `src/components/Shell.tsx`, `src/lib/use-shared-state.ts`, `src/components/ToolsRuntime.tsx`.

## AV-025

**Tokens, inline styles and legacy CSS are not consistently governed** · P2 · Design inconsistency

**Baseline observation.** Global311 styles, CSS Modules and inline values coexist; semantic status and responsive hierarchy require contextual comparison.

**Candidate action / next step.** Canonical design contract and module pass; do not rewrite all styling during security correction.

**Proof and limits.** Module/source inventory; no full accessibility or visual certification

**Status:** DEFERRED_MODULE_PASS. **Owner:** Technical lead.

**Source:** `src/app/strict311.css`, `src/app/owner311.css`, `src/components/FrontDeskCommand311.tsx`.

## AV-026

**Bounded queries and request-driven reconciliation limit completeness** · P2 · Scale/performance/coverage gap

**Baseline observation.** Several lists cap at1000; broad reconciliation does repeated work; visible-client polling is not continuous background processing.

**Candidate action / next step.** Disclose truncation; paginate/key reads; measure load and event growth; move durable scheduling/reconciliation to controlled server execution.

**Proof and limits.** Requirement/control/source refresh paths; no load/soak benchmark

**Status:** OPEN. **Owner:** Technical lead.

**Source:** `src/server/requirement-engine.ts`, `src/server/shared-refresh-lease.ts`, `src/components/SourceReconciliationBridge.tsx`.

## AV-027

**Initial architecture and checklist diverged from active implementation** · P2 · Documentation drift

**Baseline observation.** Initial architecture still describes browser simulation; completion checklist implies Parrot/birthday gaps despite implemented adapters/history.

**Candidate action / next step.** Canonical index distinguishes actual stores, implemented features and acceptance; legacy document explicitly subordinate/historical.

**Proof and limits.** Pinned documents and read-only schema/data-count metadata

**Status:** CANDIDATE. **Owner:** Technical lead.

**Source:** `docs/architecture.md`, `docs/house-os-v1-completion-checklist.md`.

## AV-028

**Vulnerable dependencies and a post-build test install changed the tested tree** · P1 · Dependency / reproducibility

**Baseline observation.** Baseline audit reported vulnerable dependencies; CI installed untracked Playwright after build.

**Candidate action / next step.** Lock Playwright1.63.0, preserve safe PostCSS>=8.5.23, clean install and audit before build; no post-build package resolution.

**Proof and limits.** Artifact9978657966: npm audit0, dependency-tree exit0; final clean CI still required

**Status:** CANDIDATE. **Owner:** Technical lead.

**Source:** `package.json`, `package-lock.json`, `.github/workflows/ci.yml`.

## AV-029

**Deployed schema/migration lineage needs reconciliation** · P2 · Database provenance / maintenance

**Baseline observation.** Live table/migration metadata does not map one-to-one with local migration files; citext is in public schema. Server-only no-policy RLS notices are intentional.

**Candidate action / next step.** Record drift and advisor; dependency-aware extension migration review. Do not add permissive RLS to hide informational notices.

**Proof and limits.** Read-only Supabase metadata/advisor inspection, 5Sep2026

**Status:** OPEN. **Owner:** Technical lead.

**Source:** `database/migrations/0002_runtime_infrastructure.sql`, `database/migrations/0006_binding_layer.sql`.

## AV-030

**Senses maturity and ROI are not demonstrated** · P2 · Intelligence / evidence gap

**Baseline observation.** Sense device/observation counts were zero at read time; illustrative learning examples and earlier percentages were not measured operating outcomes.

**Candidate action / next step.** Keep measured/derived/predicted and roadmap distinct; establish pilot baseline and attribution before ROI claims.

**Proof and limits.** Metadata-only inspection; recovered illustrative presentation source

**Status:** OPEN. **Owner:** Product + Operations.

**Source:** `src/server/three-s-read.ts`, `src/app/api/senses/music/route.ts`.

## AV-031

**Concurrent account administration can evade sequential safeguards** · P1 · Administrative atomicity

**Baseline observation.** Last-admin and permission/profile writes span multiple reads/documents; initial bootstrap and code allocation also need concurrency proof.

**Candidate action / next step.** Candidate improves sequential checks; transaction/locking and session revocation/reset assurance still require dedicated migration/service work.

**Proof and limits.** Administration code review; concurrency not covered by current pure tests

**Status:** OPEN. **Owner:** Technical lead.

**Source:** `src/app/api/auth/users/route.ts`, `src/server/access-assignments.ts`, `src/server/house-store.ts`.

## AV-032

**Some shared scopes and legacy client methods no longer match canonical APIs** · P2 · Contract/UI mismatch

**Baseline observation.** FrontDesk programming checks use a date scope missing from generic allowed registry; legacy HouseRuntime methods still depend on forbidden snapshot paths.

**Candidate action / next step.** Map every live UI action to explicit supported command; remove or migrate dead legacy methods only with call-site evidence.

**Proof and limits.** Client/shared-scope inspection; old code cannot be declared unused from lexical search alone

**Status:** OPEN. **Owner:** Technical lead.

**Source:** `src/components/FrontDeskCommand311.tsx`, `src/server/shared-state-policy.ts`, `src/components/HouseRuntime.tsx`.
