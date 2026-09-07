# Verification record — first architecture correction candidate

**Disposition: review candidate; not a production release and not closure of all 32 findings.**

The canonical architecture and repository-wide audit inventory are prepared. The first structural correction batch has passed the gates below. Remaining findings, policy decisions and rollout evidence remain explicit release blockers.

## Pinned evidence

| Item | Evidence |
|---|---|
| Production comparison baseline | `303b74492d7805d602977c2b8f2dfe3a66912fae` |
| Isolated audit branch | `audit/canonical-architecture-v1` |
| Tested application/correction commit | `d36799d6cf3e5895f06dc91e2f42503c00f0bcfa` |
| Successful exact-commit CI | [House OS CI run 34000567386](https://github.com/houseosmx/houseosmx/actions/runs/34000567386) |
| Application job | `101398565179`, success |
| Disposable PostgreSQL job | `101398565104`, success |
| Application evidence artifact | `9979387760`, `architecture-regression-34000567386-1` |
| Database evidence artifact | `9979356391`, `postgres-invariants-34000567386-1` |
| Time of evidence | 6 September 2026 UTC; audit began 5 September 2026 |

This record is added after the tested application commit. Documentation-only follow-up commits must still run the configured exact-head CI before promotion. Neither this record nor a draft PR is proof of a Vercel deployment.

## Results

| Gate | Result | Scope and limitation |
|---|---|---|
| Clean lockfile installation | Passed | `npm ci`; no post-build package replacement |
| Dependency audit | Passed | Zero reported vulnerabilities in the captured npm audit; not a proof of absence of security defects |
| Typecheck | Passed | TypeScript compile-time checking |
| Unit/acceptance tests | 429 passed across 78 files | Includes API denial, explicit permissions, command/verification, source ordering, occupancy, evidence and snapshot regression tests |
| Production build | Passed | Production-mode application compilation, not production deployment |
| Chromium browser scenarios | 6 passed, 0 skipped, 0 failed, 0 flaky | Fresh synthetic SQLite storage; no live PMS/POS or hosted database credentials |
| Managed-store migration invariants | Passed on disposable PostgreSQL 17.11 | Affected schema subset only; migration 0017 not applied to the live database |
| Production promotion | Not performed | Production branch and application were not changed by this audit |
| Live database changes | Not performed | Supabase inspection was read-only |
| Live operational acceptance | Not performed | Requires controlled property pilot and approved operating rules |

The earlier 427-test figure in the initial audit checkpoint is superseded by 429 tests after two permission-registry regressions were added. The original W3 baseline was 363 tests and five browser scenarios.

## Browser scenarios actually exercised

1. Canonical Requirement matching, governed task evidence/submission, independent verification, publishing, navigation and history.
2. No-show structured consequences and functional-lead verification.
3. Confirmed overbooking explicit resolution outcomes and refusal of self-verification.
4. Capacity source clearance followed by independent lead verification.
5. Bathroom blocker, Maintenance submission, distinct Maintenance verifier and physical condition re-verification.
6. Anonymous and view-only API denial, superior-account protection, direct-route restriction and shared-write authority boundaries.

This is not a claim of a dedicated complete browser suite for every W3 workflow, every device, every role, every property or every integration failure mode.

## PostgreSQL behavior actually exercised

The test applies migrations 0002, 0006 and candidate 0017 to a disposable database with test-only roles. It checks twenty two-writer first-creation races, requiring one successful revision-one write and one conflict rather than silent overwrite. It checks stable Requirement ID and creation time under keyed upsert, refusal of provenance mutation, denied anonymous/authenticated access and allowed service-role access.

A full historical Supabase migration replay, Vault/cron behavior, backup restoration, hosted schema rollout and production smoke tests remain outside this proof.

## Corrections discovered by the stronger gate

The first candidate CI run (`34000034722`) passed unit tests, build and PostgreSQL checks but failed two browser cases. Removing unsafe read-to-execute compatibility exposed that legacy execution capabilities were missing from the selectable permission registry. The registry now explicitly names those capabilities; read grants still do not synthesize execution or administration. A Maintenance fixture also named a nonexistent permission and now uses an explicit legitimate Tools read capability.

The final successful run retained the negative assertions and used separate authenticated verifiers. No production permission guard was weakened to make the suite pass.

The local managed Chromium environment could not navigate to localhost because of an administrator restriction. That restriction was not bypassed. Browser proof comes from GitHub CI; local HTML document layout was checked independently with static content.

## Remaining release gates

The variance register remains authoritative: 3 P0, 22 P1 and 7 P2 findings, with candidate, residual, migration, open-policy and deferred statuses kept separate. A candidate correction is not a deployed fix. In particular, unresolved state/event atomicity, object-level disclosure minimization, last-owner/bootstrap races, readiness override semantics, complete demand-cycle history, money policy, tenant isolation and controlled rollout/restore evidence are not relabeled cosmetic work.

Before production promotion: review the change set, resolve or explicitly gate high-consequence findings, confirm preview credential separation, test and schedule the database migration, prove recovery/rollback, and recheck the exact release commit in the target environment. Do not merge the draft merely because CI is green.
