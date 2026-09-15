# House OS Production deployment reference

**Current status:** Managed Production deployment is established. The creation and migration steps below are retained as historical setup instructions, not work still required for the live system. Every release must still prove hostname, Vercel environment, deployment ID, exact Git SHA and database identity before drawing Production conclusions.

## Target

Staff phones, reception computers and management laptops connect over HTTPS to one hosted House OS application backed by managed PostgreSQL.

## Storage modes

House OS now has one server storage contract with two implementations:

- `sqlite` — local fallback used when Supabase server credentials are absent.
- `supabase` — managed PostgreSQL used when `SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_URL` is paired with `SUPABASE_SECRET_KEY` (preferred) or the legacy `SUPABASE_SERVICE_ROLE_KEY`.

The server secret is server-only. Never prefix it with `NEXT_PUBLIC_` and never expose it in browser code, logs or documentation.

## Historical setup — create the managed database

Create a Supabase project and run these migrations in order from the SQL editor:

1. `database/migrations/0001_core.sql` — long-term normalized House OS schema.
2. `database/migrations/0002_runtime_infrastructure.sql` — current users, sessions and revision-controlled shared runtime documents.

The runtime tables have Row Level Security enabled and intentionally expose no anon/authenticated policies. The Next.js server accesses them with the service-role key.

## Historical setup — migrate the proven local state

On the computer currently running the proven local House OS instance, set these environment variables temporarily:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Then run:

`npm.cmd run migrate:production`

This copies named users, their existing salted PIN hashes, and House + Tools shared documents into managed PostgreSQL. Active browser sessions are intentionally not migrated; everyone signs in again on the hosted deployment.

## Hosted configuration

Set these server environment variables in the hosting provider:

- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY` (preferred) or `SUPABASE_SERVICE_ROLE_KEY` (legacy)
- `HOUSEOS_REQUIRE_MANAGED_DB=true`

Do not set `HOUSEOS_DB_PATH` in hosted production.

`HOUSEOS_REQUIRE_MANAGED_DB=true` makes `/api/health` return 503 if the hosted application cannot reach the managed database or accidentally falls back to SQLite.

## 4. Deploy

Deploy the Next.js repository using a Node.js-capable hosting provider. Vercel is the default recommendation for this repository because it is a standard Next.js deployment.

After deployment, verify:

- `/api/health` returns HTTP 200.
- `storage.mode` is `supabase`.
- `storage.managed` is `true`.
- Mario can sign in with the migrated PIN.
- Jair can sign in separately.

## Production acceptance test

Use two physical devices, not two tabs on one device.

1. Mario signs in on a manager laptop.
2. Jair signs in on a reception phone/computer.
3. Jair moves one assigned task `OPEN → IN_PROGRESS`.
4. Mario sees the same state without refreshing.
5. Audit Trail shows `ACTOR · JAIR`.
6. Restart/redeploy the hosted app.
7. Confirm users and task state survive the restart.
8. Disconnect Jair's device, change server state elsewhere, reconnect, and confirm the stale client does not silently overwrite the newer revision.

## Production boundary

The original Batch 4 boundary has been completed. Every later operator-facing release still follows the same principle: a successful CI build or database connection is insufficient without exact-environment proof and the required hosted operator acceptance.

# Provider outage resilience

External-provider degradation must reduce House OS request pressure rather than increase it. Polling code must prevent overlapping requests, use bounded exponential backoff for provider/network failures, and reset only after a successful canonical read. Server-side provider waits must remain bounded below the hosting timeout. Provider failure must remain distinct from failed authentication or established operational truth, and recovery must not replay stale writes automatically.
