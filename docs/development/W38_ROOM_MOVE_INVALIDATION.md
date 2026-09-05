# W3.8 · Room-Move Invalidation

## Purpose

Make a Cloudbeds room or bed assignment change alter House OS operational truth without transferring stale work, evidence or VERIFIED READY status to the wrong physical unit.

The governed chain is:

**Cloudbeds assignment observation → assignment change detected → stale readiness superseded → physical consequence classified → fresh Requirement when required → Cleaning / verification → retained history**

## Source-of-truth boundary

Cloudbeds remains authoritative for the reservation's current assigned accommodation unit and checked-in state.

House OS remembers prior observed assignments so it can detect a material change. It never invents a room move from a missing or ambiguous assignment: both the previous and current assignments must be known before a move is recorded.

## Two different consequences

### Pre-arrival reassignment

If a reservation has not checked in and Cloudbeds changes its assigned room/bed:

- the old arrival-readiness Requirement is superseded;
- current readiness follows the newly assigned physical unit;
- VERIFIED READY does not transfer from the former assignment;
- no Cleaning turnover is invented for the old bed because House OS has no evidence the guest occupied it.

### In-house physical move

If the guest is already checked in and Cloudbeds changes the assigned physical unit:

- the vacated old unit receives fresh turnover demand;
- the physical work id remains stable as `turnover-{operating-date}-{cloudbeds-unit-id}`;
- the new demand cycle receives move-specific Requirement provenance;
- any stored work/evidence/verification older than the assignment change is invalidated;
- the current occupied unit receives the normal stayover/current-stay consequences from Cloudbeds truth;
- VERIFIED READY never transfers between beds.

## Durable assignment memory

House OS stores a bounded Cloudbeds room-assignment ledger under the internal shared scope:

`cloudbeds-room-move-ledger-v1`

The ledger records current known assignment per reservation and deduplicated move events with:

- reservation and guest identity;
- prior and current assignment phase;
- prior and current physical units;
- removed and added units;
- detection timestamp.

This memory is required because a current Cloudbeds snapshot alone cannot prove that an assignment changed.

## Work invalidation

A room-move turnover contains `assignmentChangedAt`. Stored work is stale when its last authoritative update predates that timestamp.

When stale:

- status becomes `OPEN`;
- previous work evidence is not accepted for the new cycle;
- previous verifier / VERIFIED READY acceptance is cleared;
- the invalidation is persisted by the live operations refresh, not merely hidden in one browser;
- a stale client still cannot advance work because the Housekeeping server applies the same effective-state check before every transition.

## Requirement continuity and supersession

Room moves distinguish **stable physical work identity** from **governed demand-cycle identity**.

For a fresh in-house move cycle, the Requirement source reference is:

`{stable-turnover-work-id}:move:{room-move-id}`

This permits a previously VERIFIED turnover Requirement to remain immutable historical evidence while a new Requirement opens for the newly created physical demand.

Active Cloudbeds Requirements tied to the former assignment are marked `SUPERSEDED`, including applicable:

- old arrival-readiness Requirements;
- old stayover Requirements;
- prior active turnover-cycle Requirements on the vacated unit.

Historical VERIFIED Requirements remain historical; they are not rewritten as though the earlier work never happened.

## Safety invariants

1. Missing assignment data never becomes a fabricated room move.
2. Pre-arrival reassignment never fabricates Cleaning work on an unoccupied former bed.
3. In-house move never carries READY, evidence or work progress from the earlier cycle into the newly vacated-bed turnover.
4. VERIFIED READY is always attached to one physical bed and one valid demand cycle.
5. Cloudbeds remains read-only from House OS.
6. Room-move handling does not weaken W3.6 physical acceptance or W3.7 late-checkout release controls.

## Closure contract

W3.8 is closed only when:

1. assignment changes are durably detected and deduplicated;
2. ambiguous/missing assignments do not create false moves;
3. pre-arrival reassignment supersedes stale readiness without creating turnover;
4. in-house moves create fresh turnover on the vacated physical unit;
5. stable physical work identity is preserved while the Requirement receives new move-cycle provenance;
6. stale work and VERIFIED READY are durably invalidated;
7. stale old-room Requirements are superseded;
8. Housekeeping server transitions cannot bypass the new cycle;
9. unit/acceptance tests pass;
10. production build passes;
11. Chromium browser E2E passes;
12. the exact final commit deploys successfully.
