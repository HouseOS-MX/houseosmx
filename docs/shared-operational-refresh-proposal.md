# Shared operational refresh and Housekeeping notification proposal

Draft only. No live scheduler, database, provider, Realtime, permission or deployment configuration has been applied.

## Existing source system

The existing canonical documents, source adapters, archive readers, per-document CAS and durable refresh leases remain authoritative. Operational reads do not acquire a refresh lease, invoke a provider loader, wait for initial provider population or renew source timestamps. Missing/expired source data remains Unknown. Five-minute freshness and the existing source-specific retention/expiry controls remain distinct. DOB's existing ten-minute producer/negative-evidence rules are preserved.

A production-only authenticated GET /api/system/live-source-refresh runs one Cloudbeds and one Parrot job for the configured property. The existing shared CAS lease is retained for the complete five-minute cadence, not released immediately after success. The 240-second runtime is shorter than that lease. Failed jobs retain previous evidence with its original clock. Parrot orders/items, sales projection and drink-category projection share one atomic canonical document and the existing bounded pagination/rate-limit handling. Public report responses omit the internal projections.

The Cloudbeds job confirms PMS, derives the existing turnover queue/date, establishes existing governed backing, then confirms current guests and the existing nationality, party, capacity and DOB sources. It does not add financial/business/history refreshes. Historical/manual financial requests retain their existing on-demand paths. Explicit detail/audit/provider-administration routes are not converted to new background polling.

## Scheduler proposal requiring Control approval

Keep all three existing cron definitions byte-for-byte. Add a separate five-minute authenticated scheduler trigger (*/5 * * * *) to the new route only after Control approves runtime/cost and source bootstrap. Reuse the existing CRON_SECRET; never expose it in a client, URL, report or log. Do not add a Preview trigger. The route denies non-production and invalid/missing credentials, including a cron header without the secret. Bootstrap/confirm retained PMS, guest, DOB and Parrot documents before releasing saved-only consumers; otherwise they truthfully show Unknown until the first successful job.

A job is coordinated per configured property/source, not one HTTP provider request: existing bounded pagination can require multiple provider calls. A cold/failed job is not advertised as confirmed. Check workload/runtime and provider quotas in a separately authorized staging or release step. No Production provider calls were made for this package.

## Internal changes

Existing Housekeeping action POST remains the durable writer with its inspection, person binding, CAS, audit and Requirement lifecycle controls. Saving is not put on a five-minute timer. Front Desk accepts a confirmed action through a canonical reread, not a redundant generic shared-state PUT. Notifications carry only dated scope, revisions and changed record keys. The recipient must obtain authorized canonical state. A gap, deletion, reconnect or advanced revision forces canonical recovery; no action is replayed.

The same-origin cookie-authenticated SSE endpoint retains the existing HOUSEKEEPING_VIEW and property boundary. It rechecks identity/effective access before sending changed keys. It is not a public Supabase subscription and exposes no raw table rows, credentials or personal data. The generic shared-state scope/role permissions are unchanged. A role without that existing Housekeeping reader permission remains denied; no new grant is inferred from a verification button.

## Realtime/runtime proposal requiring Control approval

The included bounded fallback uses one two-second metadata observer per dated scope per server process, shared by that process's subscribers, and a 55-second authenticated SSE stream. The existing ten-second client metadata/focus recovery remains. This improves latency and changed-record payload size but increases idle database requests for a small number of devices; it is not a universal database-load reduction. Multiple serverless processes do not share an in-memory observer. Measure active connections, fan-out, function lifetime, reauthentication and query cost before release.

Preferred future configuration, if approved: private Supabase Broadcast/Realtime authorized through the existing House OS session on a server bridge; carry revision-only invalidations and retain canonical rereads/reconnect recovery. House OS custom sessions are not automatically Supabase Auth. Do not publish raw shared-document rows, use a public channel, expose a service credential, relax RLS or create an authorization workaround. This proposal applies no Realtime configuration and requests no migration.

Official guidance: https://supabase.com/docs/guides/realtime/concepts and https://supabase.com/docs/guides/realtime/authorization .

## Integration and rollback

Lane A's released DOB details files are preserved. Lane C's released staff-overview operating-date correction is preserved byte-for-byte; Lane B's pending work is excluded. Merge deployment guards by union, preserving all released guards and the three crons. Before release, reverify Production, integrate any newly authorized release and rerun affected checks. Retain the previous READY deployment. If the separately enabled trigger is used, disable that trigger when rolling consumers back; do not delete canonical caches, archives, Requirements, verification history or audit records.

