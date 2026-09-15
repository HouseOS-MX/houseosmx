# Four-gate closure candidate

Scope: close the four release gates from the frozen 28-item sweep. Do not reopen the wider sweep. Start: `ad4aee2431362813dd9176de8469211cd8e3adf8` on `hardening/frozen-sweep-20260915`.

## Schema prerequisite

Only isolated Supabase `ibpervapzxpkpxhuownv` has received these migrations, in order:

1. `0020_hardening_session_integrity.sql` — applied version `20260915173354`.
2. `0021_hardening_legacy_document_creation.sql` — applied version `20260915173457`; newer Preview writer preserved.
3. `0022_hardening_user_update_transaction.sql` — applied version `20260915173530`.
4. `20260915173613_hardening_login_attempts.sql` — applied version `20260915175004`; required by the PIN gate.

Never deploy this candidate against a database missing the new RPCs. Health's existing user-count check alone does not prove these schema prerequisites.

Direct hosted SQL assertions verified the new session function, credential invalidation, atomic account/audit persistence, stale-command rejection and PIN threshold. Synthetic activity ran inside one transaction and was rolled back. Users remained 24, sessions 120, documents 102; user/document digests and old canonical writer definitions remained unchanged. The limiter table remains empty. New RPCs are service-role-only; counter table has RLS and no anonymous/authenticated grants.

Rollback: first remove new-candidate traffic; drop only the new limiter RPC then its table, account-update RPC, verified-session-v2 RPC, credential invalidation trigger then function. No CASCADE. Do not replace the existing Preview canonical writer (0021 was a no-op). Do not restore revoked sessions: reauthenticate if a subsequent intentional credential change revoked one. Do not delete migration history or broad operational data.

## PIN protection

Before looking up an account or checking its PIN, atomically reserve one of 5 attempts per network origin + supplied user code, and one of 30 per origin, within a 15-minute window. All correctly shaped attempts count, including successful ones; success cannot reset another concurrent request's budget. Denied attempts do not extend expiry. There is no automatic replay of an uncertain reservation. A storage/config/origin failure denies access.

The Vercel-overwritten `x-vercel-forwarded-for` header is the only hosted origin input. Missing, malformed or multi-address values fail closed. IPv6 is normalized to /64; mapped IPv4 shares the IPv4 bucket. Counter keys use a server-side HMAC, with no PIN, raw address or account-existence marker stored. No new secret is needed for HMAC: the existing managed server key supplies key material with a separate domain prefix. Non-Vercel local development uses local SQLite budgets and ignores forwarded headers.

The same supplied code is subject to the same error and throttle response whether it exists or not. Missing managed accounts still perform a dummy scrypt to avoid the previous cheap account-missing branch. No account-wide lockout is added: exhausting one origin's budget does not prevent that account signing in elsewhere. Deliberate abuse from the same shared network can consume that network's budget; distributed attackers with many origins are not completely prevented. This materially bounds online guessing without claiming protection against every botnet or changing the PIN design.

References: [Vercel origin-header semantics](https://vercel.com/docs/headers/request-headers), [Vercel cron authorization](https://vercel.com/docs/cron-jobs/manage-cron-jobs).

## Exact Preview configuration still required

Branch-only `SUPABASE_URL=https://ibpervapzxpkpxhuownv.supabase.co`, the existing isolated replacement `SUPABASE_SECRET_KEY`, `HOUSEOS_PREVIEW_ISOLATED=true`, `HOUSEOS_PREVIEW_SUPABASE_REF=ibpervapzxpkpxhuownv`, `HOUSEOS_REQUIRE_MANAGED_DB=true`, and a server-only `CRON_SECRET`. No Production scope. No Preview-wide inheritance. Preserve PR107/109 survivor entries.

As of this candidate preparation, Vercel connector access returned deployment-not-found, although the signed-in dashboard was accessible. Supabase's saved named replacement key was visible but its copy/reveal controls returned no usable secret. No new Vercel configuration was saved, no key was rotated and no deployment was created. Do not interpret existing survivor health/authentication as acceptance of this unpublished candidate.

## Acceptance boundaries

Vercel schedules run only on Production. Isolated Preview can test an authorized invocation of the actual deployed route and the three denial cases; it cannot prove a naturally scheduled Vercel invocation. All three actual route handlers have deterministic authorization coverage locally. Missing/forged/incorrect authorization must fail before any job executes.

Browser regression scenarios share one disposable local test DB. Workers now retain the parent's exact test DB path. A test fixture clears only local login budgets between independent scenarios; the limiter remains active inside each scenario, including the new browser denial/refresh test. No runtime test bypass was added.

Hosted outage/522, rollback/recovery and operator feedback: **NOT TESTED; documented residual test limitation.** Exactly-once delivery after a lost write response remains unproven; automatic failed-payload replay prevention is proven by the accepted PR109 local work.

No Production changes. No merge or Production deployment authorization is granted by this document.
