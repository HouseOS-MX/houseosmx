# OA-011: User administration and privilege delegation

Status: local technical remediation; hosted Operator Acceptance NOT TESTED.

## Current Production path and boundary

RECONSTRUCTED from source verified against Production SHA 778acb7349431ac0def732caa89fec2b04a2f380: The generic access-document PUT only required USER_ADMIN, which USER_VIEW gains through compatibility. The dedicated create route checked USER_CREATE but did not evaluate implicit Owner ROLE_DEFAULT/ALL authority. Role edits and privileged PIN resets had the same missing effective-grant boundary.

Expected/enforced boundary: Generic client access-document replacement is forbidden. Dedicated identity mutations retain their individual action permissions and must stay within the actor’s effective permissions and property scope. Effective full-access grants, including implicit defaults, require USER_FULL_ACCESS_GRANT. The initial create/default authority and interim role-change authority are checked before any write, so a later assignment failure cannot introduce authority the actor lacks.

The current deployment was observed read-only as Production/Current/Ready at houseosmx.vercel.app, deployment dpl_549ZWknG6Waq1CqVNZPh9BGaKcPB. No exploit or Production write was attempted. This confirms code exposure, not exploitation.

## Narrow patch

- src/app/api/shared/[scope]/route.ts
- src/app/api/auth/users/route.ts
- src/server/user-grant-policy.ts
- tests/p0-users-authorization.test.ts

## Focused regression coverage

14 local tests execute the actual HTTP route with synthetic identities and mocked storage. Denied cases assert rejection before the write/read storage spy; permitted cases assert success.

Allowed: Administrator creates Owner; bounded administrator creates a subordinate with capabilities they hold; permitted PIN reset of a bounded identity.

Denied: Viewer create; generic access replacement including ALL; implicit/explicit/transient full grants; privileged PIN reset; foreign property; delegation above actor.

## Limits and review risks

Existing users and grants are not repaired or revoked. Identity creation remains a multi-write operation; this patch bounds intermediate authority but does not redesign transactionality. Narrow administrators cannot create a role whose initial default authority exceeds theirs.

Local branch: fix/p0-user-authorization. No remote PR or Preview deployment. Rebased onto the exact canonical commit 778acb7349431ac0def732caa89fec2b04a2f380; only this P0 patch is applied. Do not merge or deploy without a new instruction.

Hosted seven-step Operator Acceptance is NOT TESTED. It needs a deployed isolated Preview and synthetic role/work fixtures; no production data or credentials may be used. Full-project TypeScript remains blocked by three unchanged errors in tests/deeper-house.test.ts (lines 9, 20, 35). Application-source TypeScript and focused tests pass in the local combined compatibility copy. No P1/P2 repair is included.
