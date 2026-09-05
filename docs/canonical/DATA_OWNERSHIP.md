# 3. Data architecture and source ownership

## Authority matrix

| Domain | Authoritative source | House OS owns | Must not infer |
|---|---|---|---|
| Reservation, stay dates/status, assigned accommodation | Cloudbeds adapter and freshness-bearing source snapshot | Governed consequences of observed changes | Departure from elapsed time, room demand from guest count alone |
| Room/bed physical identity | Validated property catalog and Cloudbeds mapping | Mapping confidence and reconciliation work | Exact bed from an ambiguous label |
| Cleaning/readiness | Identified House OS work plus current physical inspection | Requirement cycle, evidence, verifier and release | READY merely from PMS housekeeping cleanliness or manual decoration |
| Guest recovery | Identified case history and explicit guest follow-up | Separate operational and guest outcomes | A technical repair automatically recovers the guest |
| POS sales/orders | Parrot read adapters and retained source history | Operational projections and learned patterns | Missing access means no sales occurred |
| Financial expectations | The named accounting/source period | Actual counts, evidence and governed variance resolution | A dashboard estimate is a reconciled ledger balance |
| People and access | Canonical Person plus authenticated account and access assignment | Permanent identity, properties and explicit capabilities | Display name, attendance or directory edit grants certification |
| Standards | Approved, versioned property policy | Executable snapshot and application to a Requirement | Current code proves original managerial approval |
| Environmental observations | Identified devices/providers and timestamped observations | Sense records, confidence and derived Signals | No sensor data means acceptable conditions |
| Operational history | Server-owned audit/event persistence | Actor/correlation/causal linkage and retained transitions | Browser-written strings prove an action occurred |

## Current persistence map

`src/server/house-store.ts` selects SQLite or managed Supabase/PostgreSQL. Hosted operation must fail if managed storage is absent; it must not silently create per-server local databases. `house-db.ts` provides the local implementation.

| Store | Current purpose | Architecture caution |
|---|---|---|
| `houseos_users`, `houseos_sessions` | Custom user-code/PIN authentication and hashed session tokens | This is not Supabase Auth; PIN assurance, throttling, recovery and revocation need explicit security controls |
| `houseos_shared_documents` | Shared `house`, `tools`, access/controls, source snapshots, execution ledgers and other internal scopes | Scope is not yet universally property-qualified; large coupled documents increase contention and field-authority complexity |
| `houseos_requirements` | Canonical obligations keyed by provenance/policy | IDs and origin timestamps must survive conflicting projections and refresh |
| `houseos_operational_events` | Permanent operating transitions and correlation | Several writers persist source state and history separately; durable outbox/atomicity is not fully implemented |
| `houseos_standards`, `houseos_signals` | Three S relational backbone | Do not confuse this with the Tools Standard pack or assume both have identical governance |
| `houseos_sense_*`, `houseos_music_detections` | Device/observation/detection schema | Read-only inventory found no populated Sense observations/devices at audit time; this is not evidence of a live sensing service |
| `parrot_orders_history`, items and sync runs | Historical POS source retention | Their presence contradicts stale checklist wording that suggests no Parrot connection exists; validate field completeness and sync freshness separately |
| Initial normalized `properties`, `rooms`, `tasks`, etc. | Intended relational model scaffold | Read-only inventory found empty core tables; active shared-document semantics must be documented honestly |
| Evidence objects + internal `evidence:{id}` registration | Binary proof and authenticated task/property/uploader linkage | Upload and registration are not one transaction; legacy objects and orphan cleanup need a migration/retention policy |

The database inventory is a point-in-time metadata observation, not a customer-data export, activity measurement or proof every table is complete. This audit queried schema/migration metadata and the shared-write function, not guest records.

## Mutation contract

The desired command envelope is: authenticated actor + property/object scope + command type + target ID + current revision/cycle + validated payload + idempotency/correlation ID. The server loads current state, evaluates authority and business preconditions, performs the transition, persists the resulting state with audit linkage, and returns the authoritative result.

Current corrections establish `/api/tasks` for ordinary generated task execution, while existing `/api/housekeeping/work`, `/api/guest-care`, `/api/front-desk/*`, capacity, handover and guest-moment routes remain domain boundaries. Generic shared transport is not a competing transition API.

The candidate preserves partial fields and blocks generic mutations of task/guest/handover/history and canonical work scopes. Tools remains a transitional shared-document surface: field/action permissions, immutable published content, protected person identity and server-stamped Maintenance metadata narrow the boundary, but dedicated commands and object-specific DTOs are still the target.

## Concurrency and identity

Compare-and-swap must serialize both existing and absent documents. The baseline managed function locked an existing row but could not lock a missing row; two first writers could both succeed at revision one. Candidate migration 0017 takes a transaction-scoped lock for the scope before checking the revision.

The migration also aligns managed Requirement upserts with the local store by preserving permanent ID and created_at and rejecting changes to immutable provenance. Test these properties against PostgreSQL, not only a JavaScript object model. Do not mistake this fix for a complete transaction across every shared document, Requirement and audit event.

Commands that touch multiple independent stores still need a transaction or durable outbox/retry mechanism. Returning an explicit projection warning is better than hiding failure, but it is not equivalent to guaranteed eventual delivery. That distinction remains a P1 architecture variance.

## Clocks and freshness

Use separate values for source occurrence, observation, ingestion, Requirement creation, owner acceptance, first meaningful action, submission and verification. A refresh timestamp is not a new occurrence. A late arriving source snapshot must not overwrite a newer assignment baseline or manufacture a reverse move.

Store evaluable deadlines as dated timestamps with explicit timezone/offset. A bare `14:00`, `Today`, or unzoned datetime is presentation or incomplete policy context, not a globally evaluable deadline. The candidate deadline evaluator fails closed on ambiguous time. Existing producers still need systematic conversion from their authoritative operating date/timezone.

Late checkout can shorten the usable cleaning window before the clock reaches the nominal arrival deadline. Calculate the interval from the later of now and the authorized future release time. A checked-in/occupied assignment remains a hard release block regardless of that estimate.

Source snapshots need freshness, completeness and provenance. Missing records can mean an incomplete fetch, not cancellation. Uncertain assignment gaps cannot prove physical movement. Capacity confirmation must use uncapped minimum provable unit demand, conservative capacity and the actual scan horizon.

## Client state and offline behavior

Browser state is a view cache. It does not own the operational truth. Cache identity must include authenticated account and scope; old unrestricted snapshots cannot be replayed into a restricted session. Logout/session change clears the local view and rejects late responses from the former identity.

The candidate shared hook makes local `setState` projection-only and uses explicit `commit` for permitted writes. Protected scopes are read-only through that transport. It does not claim offline execution. Rejected writes are not queued for silent future replay. A 403 is an authorization failure, not an offline status; a 409 is a concurrency conflict, not a successful save.

Some callers still announce success before awaiting a rejected commit. Those must be corrected during targeted UI acceptance; the new transport alone cannot make every existing success message truthful.

## Event propagation and Daily Brief

Server audit events are facts about transitions. Signals are interpretations. Programming events are hospitality plans. Keep these namespaces and lifecycle contracts separate.

The current system uses request-triggered reconciliation, visible-client refresh bridges, shared refresh leases and a morning-cycle scheduler. It is not a proven always-running message bus. A 60-second client poll while an interface is visible is not equivalent to background detection when every browser is closed.

A Daily Brief snapshot should retain operating date, generation time, source statuses and linkage to current Requirements. Opening the brief must not silently create another copy of the underlying obligation. A failed/unavailable source should be visible; yesterday's value must not be labeled today's live truth.

## Privacy, retention and isolation

Minimize raw DOB, guest identity, financial and staff records in each response. Application service-role access bypasses ordinary RLS restrictions by design, making server authorization and DTO minimization essential. RLS being enabled is not proof of application permission correctness.

The advisor's “RLS enabled, no policy” information matches the deliberate server-only table design; do not add broad public policies merely to clear that notice. The public-schema citext warning remains a reviewed migration task, not a reason for untested production DDL.

Do not delete unresolved cycle history to keep a bounded list small. Define separate operational retention, personal-data retention, evidence-object retention and archival retrieval. Multi-property deployment requires property-qualified keys, membership checks and integration credentials at every boundary before a second property shares the same runtime.
