# OA-012: Tools collection and maintenance action authority

Status: local technical remediation; hosted Operator Acceptance NOT TESTED.

## Current Production path and boundary

RECONSTRUCTED from source verified against Production SHA 778acb7349431ac0def732caa89fec2b04a2f380: TOOLS_SCHEDULE and other TOOLS_* capabilities expanded to TOOLS, which authorized replacement of every Tools collection. A scheduler could submit maintenance VERIFIED without the maintenance action gate.

Expected/enforced boundary: Keep existing scope/property gates, then authorize every changed collection/action server-side. Navigation capability does not authorize another collection. Maintenance creation, assignment, evidence, completion, reopen and verification require their respective capabilities. Verification requires prior submitted work, stored evidence, a named assignee and an independent actor; source provenance and verified outcomes cannot be rewritten via a snapshot.

The current deployment was observed read-only as Production/Current/Ready at houseosmx.vercel.app, deployment dpl_549ZWknG6Waq1CqVNZPh9BGaKcPB. No exploit or Production write was attempted. This confirms code exposure, not exploitation.

## Narrow patch

- src/server/shared-tools-authorization.ts
- src/app/api/shared/[scope]/route.ts
- tests/p0-tools-authorization.test.ts

## Focused regression coverage

18 local tests execute the actual HTTP route with synthetic identities and mocked storage. Denied cases assert rejection before the write/read storage spy; permitted cases assert success.

Allowed: Authorized schedule edit/publish, maintenance assignment/submission, and independent maintenance verification.

Denied: Scheduler or TOOLS alone verifying maintenance; self-verification including ALL; missing assignee/evidence; deletion or provenance changes; unauthorized publication/certification; omitted or unknown collections.

## Limits and review risks

The existing TOOLS scope gate remains; no extra department access is granted. Legacy generic UI can still misreport rejected saves (existing P1, not repaired). Certification accountability beyond permission checking remains P1. Defect-impact changes through generic maintenance edits fail closed. No maintenance data is repaired.

Local branch: fix/p0-tools-authorization. No remote PR or Preview deployment. Rebased onto the exact canonical commit 778acb7349431ac0def732caa89fec2b04a2f380; only this P0 patch is applied. Do not merge or deploy without a new instruction.

Hosted seven-step Operator Acceptance is NOT TESTED. It needs a deployed isolated Preview and synthetic role/work fixtures; no production data or credentials may be used. Full-project TypeScript remains blocked by three unchanged errors in tests/deeper-house.test.ts (lines 9, 20, 35). Application-source TypeScript and focused tests pass in the local combined compatibility copy. No P1/P2 repair is included.
