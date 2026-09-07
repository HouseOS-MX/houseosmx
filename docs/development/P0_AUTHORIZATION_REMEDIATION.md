# OA-017: Generic room and task verification bypasses

Status: local technical remediation; hosted Operator Acceptance NOT TESTED.

## Current Production path and boundary

RECONSTRUCTED from source verified against Production SHA 778acb7349431ac0def732caa89fec2b04a2f380: The House write policy inherited read permissions. OPERATIONS_VIEW could write manual READY controls, which take priority over source readiness, and SHIFT_EXECUTION could manufacture VERIFIED tasks without canonical verification.

Expected/enforced boundary: Room writes require ROOM_STATE_CHANGE. A generic snapshot cannot promote READY even for ALL; use canonical housekeeping verification. Generic tasks may be executed/submitted but cannot create, change, erase or revoke verified work, alter its verification policy/provenance, or delete canonical tasks. ALL replacement cannot omit guarded collections.

The current deployment was observed read-only as Production/Current/Ready at houseosmx.vercel.app, deployment dpl_549ZWknG6Waq1CqVNZPh9BGaKcPB. No exploit or Production write was attempted. This confirms code exposure, not exploitation.

## Narrow patch

- src/server/shared-state-policy.ts
- src/server/shared-verification-authorization.ts
- src/app/api/shared/[scope]/route.ts
- tests/p0-verification-authorization.test.ts
- tests/access-policy.test.ts

## Focused regression coverage

12 local tests execute the actual HTTP route with synthetic identities and mocked storage. Denied cases assert rejection before the write/read storage spy; permitted cases assert success.

Allowed: Explicit room operator applies a conservative hold; SHIFT_EXECUTION submits unverified work. Existing independent housekeeping verification tests remain passing.

Denied: Read-only room changes; manual READY shortcut including ALL; fabricated/revoked VERIFIED tasks; deleted tasks/controls; policy replacement; stale revision; wrong property.

## Limits and review risks

Legacy generic task-verification controls now fail closed. This patch does not invent a replacement generic verification workflow. Existing P1 optimistic feedback may still hide the denial in the UI. Canonical dedicated service writes remain available. Existing unsafe room/task records are not altered.

Local branch: fix/p0-verification-authorization. No remote PR or Preview deployment. Rebased onto the exact canonical commit 778acb7349431ac0def732caa89fec2b04a2f380; only this P0 patch is applied. Do not merge or deploy without a new instruction.

Hosted seven-step Operator Acceptance is NOT TESTED. It needs a deployed isolated Preview and synthetic role/work fixtures; no production data or credentials may be used. Full-project TypeScript remains blocked by three unchanged errors in tests/deeper-house.test.ts (lines 9, 20, 35). Application-source TypeScript and focused tests pass in the local combined compatibility copy. No P1/P2 repair is included.
