# OA-024: Evidence object, work and property authorization

Status: local technical remediation; hosted Operator Acceptance NOT TESTED.

## Current Production path and boundary

RECONSTRUCTED from source verified against Production SHA 778acb7349431ac0def732caa89fec2b04a2f380: GET and POST /api/evidence checked only the session, allowing a signed-in user to read a known object path or upload against an arbitrary work ID without resolved capabilities/property/work ownership.

Expected/enforced boundary: Resolve property and capabilities before storage. Upload requires CLEANING_SUBMIT, a current released authoritative Cleaning turnover, exactly one matching canonical assigned Requirement, and the assigned person or HOUSEKEEPING_REASSIGN authority. Retain a server-only evidence-access grant using the existing shared-document store (no schema migration). Read requires canonical attachment/grant and an assigned user/uploader or authorized verifier/reassigner. Closing evidence must belong to the retained closing and requires FRONT_DESK_VIEW; generic closing uploads are rejected. Responses are private/no-store.

The current deployment was observed read-only as Production/Current/Ready at houseosmx.vercel.app, deployment dpl_549ZWknG6Waq1CqVNZPh9BGaKcPB. No exploit or Production write was attempted. This confirms code exposure, not exploitation.

## Narrow patch

- src/server/evidence-authorization.ts
- src/app/api/evidence/route.ts
- tests/p0-evidence-authorization.test.ts

## Focused regression coverage

16 local tests execute the actual HTTP route with synthetic identities and mocked storage. Denied cases assert rejection before the write/read storage spy; permitted cases assert success.

Allowed: Assigned cleaner upload/read; default Reception verifier reads a canonical turnover attachment; Front Desk reads a retained closing attachment; proven legacy canonical attachment remains readable.

Denied: Anonymous, wrong property, unrelated Bar/cleaner, arbitrary/held work, mismatched date, ambiguous/unassigned Requirement, known path alone, mismatched manifest, unretained closing attachment, generic closing upload.

## Limits and review risks

Legacy evidence without a provable canonical attachment and Requirement fails closed; audit/review is needed before enabling it. If object storage succeeds but authorization metadata fails, the API reports failure and the private object may remain orphaned; it is not exposed through this route. No schema, storage credentials, or production objects were changed.

Local branch: fix/p0-evidence-authorization. No remote PR or Preview deployment. Rebased onto the exact canonical commit 778acb7349431ac0def732caa89fec2b04a2f380; only this P0 patch is applied. Do not merge or deploy without a new instruction.

Hosted seven-step Operator Acceptance is NOT TESTED. It needs a deployed isolated Preview and synthetic role/work fixtures; no production data or credentials may be used. Full-project TypeScript remains blocked by three unchanged errors in tests/deeper-house.test.ts (lines 9, 20, 35). Application-source TypeScript and focused tests pass in the local combined compatibility copy. No P1/P2 repair is included.
