# Login attempt protection

This correction adds shared admission before the existing PIN verification. It does not change credentials, Auth IDs, permissions, session issuance, revocation or the seven-day expiry policy.

## Contract

- Five failed or unfinished requests per User Code during a 15-minute observation window. Reaching five starts a 15-minute lock. Requests rejected during the lock do not extend it.
- Every code, including an unassigned/inactive code, follows the same budget and receives the same HTTP 401 message. Invalid code formats share a bounded `invalid` bucket. Unknown/inactive credentials incur dummy scrypt work.
- Account admission is shared across sources. A traffic bucket permits 100 total requests in a one-minute window, including successful and account-denied requests. Separate account buckets allow employees on one network to sign in independently.
- Production traffic identity uses Vercel's platform header only. Generic forwarded headers are ignored. IPv4-mapped addresses are normalized; IPv6 addresses share a /64 bucket. Only a SHA-256 source pseudonym is stored/logged. Missing platform identity uses one conservative fallback bucket, never unlimited admission.
- PostgreSQL time and row locks reserve budget before PIN verification, so parallel serverless requests cannot all verify a PIN before accounting for failures. An uncertain/unfinished attempt remains charged. A successful request refunds only its own live reservation, preserving concurrent failures. Admission/finalization are not automatically retried.
- Missing RPC, denied privileges, malformed replies, database failures and timeouts fail closed with HTTP 503 and no new session. Existing valid sessions do not depend on limiter availability.
- SQLite development uses a durable `BEGIN IMMEDIATE` transaction around the same decision and PIN check. It is not a Production fallback.

These are fixed observation windows, not a rolling-window algorithm. Account lockouts can be deliberately triggered by someone who knows a User Code; the lock is temporary and does not revoke existing sessions. No staff-wide or permanent lock is introduced.

## Database scope

`database/migrations/20261019041332_login_attempt_limits.sql` adds only:

1. `public.houseos_login_limits` plus one traffic-expiry index and RLS.
2. `public.houseos_login_attempt(text,text,uuid,boolean)`, an explicitly qualified SECURITY DEFINER RPC with `search_path = pg_catalog`.

Anon/authenticated/PUBLIC cannot execute it or access the table. The service role can execute the RPC but cannot directly read, clear or rewrite its table. The migration executor owns the function/table and must be the approved database administrator. No existing user, session, shared document or operational event is rewritten.

State contains counters, deadlines and at most five pending UUID/timestamp reservations per account. No PIN, salt, credential hash or session token is stored. Expired traffic rows are removed opportunistically in bounded batches using `SKIP LOCKED`; quiet periods may retain expired rows until traffic resumes. Account rows are limited to the 99 valid codes plus `invalid` and reset lazily after expiry.

Structured application `login_security` events contain only outcome (`invalid`, `limited`, `verified`, `unavailable`), public User Code bucket, source pseudonym and request UUID. `verified` means credential verification, not proof that later session creation succeeded. Provider logs retain existing safe request metadata. These events are available through normal application log retention; there is no new external logging service or operational audit writer.

## Isolated verification

```powershell
npm ci
npx vitest run tests/login-protection.test.ts tests/user-session-revocation.test.ts tests/user-code-managed-contract.test.ts tests/auth-provider-outage.test.ts
# Dedicated PostgreSQL 17, trust-authenticated synthetic cluster on 127.0.0.1:55483 only:
$env:LOGIN_TEST_PG_BIN = 'C:/path/to/disposable/postgresql17/bin'
npx vitest run tests/login-protection-postgres.test.ts
Remove-Item Env:LOGIN_TEST_PG_BIN
npm run build
npm install --no-save --package-lock=false @playwright/test@1.55.0
npx playwright test --config playwright.login-security.config.mjs
```

The PostgreSQL tests create a unique synthetic database; they never accept a managed hostname, database URL or credential. Each concurrent call uses an independent connection. Browser acceptance creates disposable local Owner/Reception accounts and uses the optimized application build. Recovery tests move only isolated stored deadlines across the real database/application clock boundary; there is no Production outage or lockout injection.

## Separate Production release authorization required

1. Reverify release/serving identity, exact candidate and migration digest. Review the inherited CI/type exceptions against the exact baseline; do not call CI green.
2. Inventory public aliases and retained Vercel deployment URLs that can still execute the old, unlimited login handler. Protect/retire those entry points through an approved release control. Deploying new code does not retrofit old immutable deployments. Do not declare exposure closed while an old login endpoint remains reachable.
3. Apply this additive SQL migration before application rollout, with an approved administrator and normal transaction/DDL confirmations. Verify RLS, exact function owner/body/ACL, service-role RPC access and denied direct table/public access. Never test wrong PINs against Production accounts. The old app ignores the new table; the new app fails closed if SQL is absent.
4. Merge the reviewed candidate only after Control approval and use the established Git-source deployment pinned to the resulting merge SHA. Verify actual serving identity and health. No new environment secrets/services are required.
5. Use legitimate operator logins in existing authorized sessions. Verify normal sign-in, refresh, authorized role visibility and unchanged existing sessions. Review safe limiter/security events; perform lockout/outage tests only in isolation.
6. Preserve the limiter table/state on rollback. Prefer a forward correction. Reverting to the old app alone restores unlimited login and is not a security-safe rollback. If a serious login regression requires fallback, Control must authorize a restricted-login route/maintenance decision first; do not silently fail open, reset PINs, revoke sessions, truncate limiter state or restore operational data.

The added table also changes the historical H1T 42-table maintenance inventory. Any future use of that old maintenance package needs a separately reviewed inventory update; this correction does not modify or execute it.

## Evidence limitations

Source inspection establishes an exposure, not exploitation. Existing bounded request/session logs do not provide a complete failed-PIN history. No Production account guessing or synthetic operational writes are permitted by this correction. Synthetic acceptance is not hosted Production or real-operator acceptance.

Design references: [OWASP authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [Vercel request headers](https://vercel.com/docs/headers/request-headers), [PostgreSQL row locking](https://www.postgresql.org/docs/17/explicit-locking.html).
