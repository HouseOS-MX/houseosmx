# OA-007: Money read/request capabilities versus settlement authority

Status: local technical remediation; hosted Operator Acceptance NOT TESTED.

## Current Production path and boundary

RECONSTRUCTED from source verified against Production SHA 778acb7349431ac0def732caa89fec2b04a2f380: expandPermissionCompatibility promoted GUEST_BALANCE_VIEW, PAYMENT_REQUEST_CREATE and OWNER_FINANCIAL_PULSE to MONEY_CONTROL. The generic House policy then accepted money-array replacement and fabricated PAID truth.

Expected/enforced boundary: Remove the read/create-to-MONEY_CONTROL promotion. Preserve explicit MONEY_CONTROL and ALL authority. Balance/pulse readers retain money visibility. PAYMENT_REQUEST_CREATE permits only appending a valid REQUESTED payment without proof, preserving all previous records. Unauthorized mixed requests fail entirely before persistence.

The current deployment was observed read-only as Production/Current/Ready at houseosmx.vercel.app, deployment dpl_549ZWknG6Waq1CqVNZPh9BGaKcPB. No exploit or Production write was attempted. This confirms code exposure, not exploitation.

## Narrow patch

- src/config/access/permission-compat.ts
- src/server/shared-state-policy.ts
- src/server/shared-money-authorization.ts
- src/app/api/shared/[scope]/route.ts
- tests/p0-money-authorization.test.ts

## Focused regression coverage

15 local tests execute the actual HTTP route with synthetic identities and mocked storage. Denied cases assert rejection before the write/read storage spy; permitted cases assert success.

Allowed: Explicit money controller settlement; request creator appends an unapproved pending request; balance reader still retrieves financial state.

Denied: Balance/pulse/request capabilities cannot approve, pay, verify, delete, or modify an existing payment or cash-control arrays.

## Limits and review risks

This patch preserves the pre-existing explicitly granted MONEY_CONTROL capability. It does not redesign granular approval workflows, correct historical payment truth, or execute a bank payment.

Local branch: fix/p0-money-authorization. No remote PR or Preview deployment. Rebased onto the exact canonical commit 778acb7349431ac0def732caa89fec2b04a2f380; only this P0 patch is applied. Do not merge or deploy without a new instruction.

Hosted seven-step Operator Acceptance is NOT TESTED. It needs a deployed isolated Preview and synthetic role/work fixtures; no production data or credentials may be used. Full-project TypeScript remains blocked by three unchanged errors in tests/deeper-house.test.ts (lines 9, 20, 35). Application-source TypeScript and focused tests pass in the local combined compatibility copy. No P1/P2 repair is included.
