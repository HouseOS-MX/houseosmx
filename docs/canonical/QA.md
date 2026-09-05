# 7. Testing, QA and assurance

## Evidence model

Every completion claim names its commit, scope, test environment, positive/negative behavior and outstanding limits. Distinguish:

- **Designed:** intended rule is documented.
- **Implemented:** code exists on a known branch.
- **Reproduced:** a baseline defect or corrected behavior was exercised.
- **Regression passed:** specified tests passed against an identified candidate.
- **Deployed:** the exact artifact reached a named environment.
- **Operationally accepted:** authorized people used the workflow under real conditions and accepted the outcome.

These stages are not interchangeable. A successful Vercel status is not proof of live role permissions, database races, correct guest experience or ROI. A missing assertion cannot be repaired by changing a report's percentage.

## Baseline evidence

Baseline `303b74492d7805d602977c2b8f2dfe3a66912fae` passed 71 Vitest files / 363 tests and five Chromium browser scenarios in CI. The browser suite covered a broad canonical workflow, no-show, two capacity cases and bathroom condition. It did not independently exercise every W3 workflow or every role/property boundary.

The audit reproduced six failures that this green suite did not detect: a read grant expanded into administration; a privileged partial snapshot could erase protected collections; a generic snapshot could forge task verification; a future zero-minute escalation could fire early; repeated A→B→A→B movement was deduplicated incorrectly; and an older source snapshot could create a reverse move.

Old browser fixtures directly wrote VERIFIED tasks and Maintenance state through shared snapshots. The candidate replaces those shortcuts with authenticated command progression and distinct verifier accounts, and tests that generic forgery is rejected. This is a stronger assurance contract, not simply more green tests.

## Required matrix

| Boundary | Positive case | Mandatory negative/edge cases |
|---|---|---|
| API authority | Correct user/action/property reaches source | Anonymous, view-only, wrong property, superior-account modification, arbitrary object ID |
| Task lifecycle | Start → policy evidence → submit → independent verify | Missing evidence/criterion, wrong stage, self-verification, renamed actor, unknown legacy submitter |
| Shared snapshots | Allowed partial edit preserves unrelated data | Protected field deletion, actor/evidence forgery, unauthorized Tools field, direct paid/verified creation |
| Source sequencing | Newer known assignment creates correct consequence | Duplicate snapshot, older snapshot, repeated movement, unknown gap, occupied source unit |
| Time | Known zoned deadline and response policy | Future zero-offset deadline, midnight, unzoned/bare clock, late-checkout compressed window |
| Persistence | One canonical obligation survives refresh/handover | First-write collision, stale revision, managed/local identity mismatch, lost event projection |
| Capacity | Provable unit demand exceeds conservative capacity | Guest count only, unknown room type, smaller later excess, stale clearance, same-person verification |
| Evidence | Registered policy-matching upload or identified inspection | MIME spoof, active content, oversized body, wrong task/property/uploader, old-cycle proof |
| UI | Accepted action rehydrates another device | Denied save, stale account response, logout cache, direct-route restriction, narrow viewport |
| Modes | LIVE consequence, PILOT/DEVELOPMENT observation | Test fixtures in production; test history becoming employee accountability |

## Coverage boundaries

The inventory covers tracked files and all API/page paths. Deep manual review is risk-weighted toward security, shared-state mutation, Requirement/turnover/cycle logic, evidence, client persistence, source contracts and CI. It is not a line-by-line formal verification of every file.

Static scans for catches, placeholders, literals, import graphs and tokens identify candidates. They do not prove a displayed value is fake, an unreachable module is dead, or a dependency is exploitable. Contextual UI review, accessibility, load/soak performance and live integration failure tests remain separate evidence gates.

The PostgreSQL regression tests only the schema subset relevant to migration 0017. It is not a full Supabase migration replay including Vault, extensions and cron. The managed database was inspected read-only; production migration application, restore drill and live smoke acceptance remain unperformed until explicitly recorded.

## Candidate evidence

See the dated audit report and generated CI results for current counts. Do not hardcode a future result into this reference before the run exists. The implementation must pass clean installation, dependency audit, typecheck, unit/acceptance tests, production build, browser tests and the isolated PostgreSQL invariant checks.

A release remains blocked by unresolved high-consequence findings even if this candidate's tests pass. Record accepted risk explicitly; do not silently redefine the scope of “complete.”
