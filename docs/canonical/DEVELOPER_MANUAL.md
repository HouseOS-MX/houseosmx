# 6. Developer manual

## Entry points

Read the canonical index, laws, current variance register and relevant W3 contract before changing a module. Record the exact starting branch/commit. Current source locations:

| Concern | Entry files |
|---|---|
| Permissions / current actor | `src/config/access/permissions.ts`, `permission-compat.ts`, `production-route-permissions.ts`; `server/access-control.ts`, `api-authorization.ts` |
| Authentication / user grants | `app/api/auth/*`, `server/house-store.ts`, `access-assignments.ts`, `domain/user-administration.ts` |
| Shared persistence / client projection | `server/house-store.ts`, `house-db.ts`, `shared-state-policy.ts`, `shared-write-boundary.ts`, `lib/use-shared-state.ts` |
| Requirement creation and lifecycle | `domain/requirement*.ts`, `server/requirement-engine.ts`, `requirement-lifecycle-service.ts`, `binding-store.ts` |
| Work commands | `domain/task-execution.ts`, `server/task-execution-service.ts`, `app/api/tasks/route.ts`; housekeeping/guest/Front Desk domain APIs |
| PMS / occupancy / capacity | `server/cloudbeds*.ts`, `room-move*.ts`, `capacity-control.ts`, `config/integrations/cloudbeds-apapacho.ts` |
| Evidence | `domain/evidence-media.ts`, `server/evidence-store.ts`, `app/api/evidence/route.ts` |
| Escalation | `domain/requirement-escalation.ts`, response/coverage/arrival modules, management-intervention function, `server/control-engine.ts` |
| Daily Brief | `server/morning-cycle.ts`, `daily-house-brief-snapshot.ts`, `published-daily-house-brief.ts` and cron/system routes |
| Standards / property policy | `config/properties/*`, `domain/standard-execution.ts`, Tools builders and authoritative policy projection |
| Database migration | `database/migrations/`; inspect deployed migration history rather than assuming every local file was applied |
| Tests / CI | `tests/`, `tests/audit/`, `e2e/`, `playwright.config.mjs`, `.github/workflows/ci.yml` |

## Feature impact template

For every material feature record: primary user question; authoritative source and freshness; property/object identity; applicable Standard/version; optional Signal and its lifecycle; Requirement creation/closure/supersession; owner and verifier; command/API; evidence; persistence and conflict behavior; downstream projections; failure/unknown behavior; migration and rollout; positive and negative tests.

Ask whether an existing capability should be extended before introducing another state store, status vocabulary, generic write path or timer. A new module may need a new view, not a new engine.

## Command discipline

Never accept `actor`, `verifiedBy`, `status`, expected source totals or evidence-registration metadata from a browser as authority. Accept an intention and permitted payload; derive the resulting state from the server's current actor and source. Check both action permission and property/object scope before upstream reads or side effects.

Validate malformed JSON, arrays where objects are required, duplicated IDs, non-finite amounts, wrong date/cycle and stale revisions. Deny the whole coupled unauthorized Tools operation instead of partially publishing a corrupted policy. Omitted snapshot fields remain unchanged.

Use stable IDs for independent actors. Reject a legacy unknown submitter for rework/explicit migration rather than claiming independence from a name. Required evidence must belong to the same target and active cycle. A signature/MIME check is only one upload defense; retain size limits, safe response headers, private storage and object authorization.

## Standards and configuration

Do not mutate a published Standard's content in place. Create a versioned successor and record its approval/effective applicability. Determine whether open Requirements retain their original policy or are explicitly migrated; do not quietly change the acceptance gate mid-work.

Keep Apapacho-specific policy in property configuration. Do not move a hard-coded policy into another generic file and call that multi-property support. A tenant migration must include shared scopes, actor membership, source credentials, queues, schedules, evidence, reports, caches and rollback.

## Local development and verification

Use the lockfile with `npm ci`; run `npm run typecheck` and `npm test`. Build with `npm run build`, then run the browser suite using the locked Playwright installation. Browser tests create an isolated SQLite database and remove managed-store/source credentials from their server environment. Do not run source fixtures against a production URL or shared live database.

The optional `HOUSEOS_TEST_CHROMIUM` points to a local browser for constrained development environments only. CI installs the browser associated with the pinned Playwright version. Record which browser/environment actually ran; these are not automatically equivalent.

Do not install or resolve additional test dependencies after the production build. That can test a dependency tree different from the built artifact. Any dependency change requires an updated lock, clean installation, typecheck, tests and build. Do not run `npm audit fix --force` blindly across a major framework change.

## Database change discipline

Migration 0017 is a candidate correction, not an already-applied production fact. Test on a fresh PostgreSQL instance with the required preceding schema subset. Assert concurrent initial writes, identity-preserving upsert, stale revision rejection, immutable provenance and restricted SQL roles.

Before applying to managed production: capture the existing function definition and migration state; establish backup/restore readiness; review affected call sites; apply as a tracked migration; repeat read-only schema inspection and a non-customer synthetic transaction/rollback test; monitor conflicts and errors. A trigger that preserves identity does not authorize unrelated row rewrites.

## Release and rollback

Use isolated branch → reviewed diff → exact-source tests/build/browser/SQL evidence → preview with non-production credentials → controlled production rollout. Branch protection and deployment gating are separate administrative controls; this repository did not prove them enabled at the baseline.

Do not merge a broad refactor because one unit test turned green. Split urgent security closure from optional cleanup where useful. Preserve the last known working deployment and record the exact source SHA. Rollback application changes must remain compatible with additive schema changes. Never undo a migration by deleting operating history.

## Failure handling

Return a rejected command distinctly from unavailable source, conflict, saved-with-pending-projection and accepted success. The UI must await the command result. An audit append failure needs a durable retry/outbox; logging a warning is an intermediate mitigation, not a full delivery guarantee.

Never swallow a source failure and call the resulting empty queue a healthy operation. A bounded queue must disclose that the result may be truncated. Dead-code deletion requires import/runtime-entry analysis and tests; a lexical search returning zero matches is not sufficient proof.

### Preview safety switch

Managed storage in a Vercel preview fails closed unless `HOUSEOS_PREVIEW_ISOLATED=true` is explicitly configured. Set it only after assigning a non-production database/credentials. The flag is a deployment declaration, not automatic proof the credentials are isolated. The audit does not enable it or copy production credentials into a preview.
