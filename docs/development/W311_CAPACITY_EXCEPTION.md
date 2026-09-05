# W3.11 · Confirmed Overbooking / Capacity Exception

## Purpose

Turn a provable Cloudbeds capacity conflict into governed House OS work without ever converting incomplete inventory data into a false overbooking claim.

The operating chain is:

**Cloudbeds physical inventory + active reservation demand → conservative capacity proof → confirmed conflict or capacity risk → persistent Requirement → explicit reservation outcomes → fresh source recheck → independent verification → retained history**

## Source-of-truth boundary

The normal House OS / Cloudbeds Today snapshot is **not** the proof source for overbooking. Its booked-unit presentation is intentionally bounded by available physical inventory for ordinary occupancy display. W3.11 therefore does not infer overbooking from that dashboard number.

W3.11 reads directly from Cloudbeds:

- the physical room/unit catalog;
- room-type identity where Cloudbeds supplies it;
- checked-in reservations;
- forward active reservations;
- assigned and unassigned accommodation-unit rows;
- reservation dates and status.

Cancelled, checked-out and no-show reservations do not contribute active future demand.

The forward technical scan is 365 days. This is source coverage, **not an SLA or escalation threshold**.

## Conservative demand model

House OS tracks both:

- **minimum provable units** — the accommodation demand definitely represented by the Cloudbeds source row;
- **maximum plausible units** — used only when the source does not return an exact accommodation-unit count.

Guest count is never converted into confirmed room/bed demand. When unit count is incomplete, guest count may bound the possible maximum and therefore create a capacity-risk state, but it cannot by itself prove overbooking.

## Confirmed overbooking

### Property-level proof

A property conflict is confirmed only when:

**minimum provable active accommodation-unit demand > physical Cloudbeds room/unit catalog capacity**

The confirmed excess is the difference between those two values.

### Room-type proof

A room-type conflict is confirmed only when known demand for one Cloudbeds room type exceeds **maximum possible capacity** for that type.

Maximum possible capacity is deliberately conservative:

**verified room-type capacity + every physically uncategorized unit**

Therefore House OS will not label a room type overbooked if missing catalog categorization could still explain the apparent shortage.

## Capacity risk

House OS uses **CAPACITY RISK · NOT CONFIRMED OVERBOOKING** when incomplete source data prevents proof, including cases where:

- minimum demand fits but maximum plausible demand could exceed property capacity;
- known room-type demand is at/over verified category capacity while physical or reservation category data remains incomplete.

A capacity risk does not create a confirmed-overbooking Requirement by itself. It remains visible until source truth becomes precise enough to clear the risk or prove a conflict.

## Persistent governed cycles

Each confirmed signal has a stable signal identity by date and scope. House OS opens a governed cycle when that confirmed signal first appears.

If the same signal is later verified closed and subsequently reappears, House OS opens a new cycle rather than rewriting the prior history.

During an open cycle:

- the Requirement remains persistent even if Cloudbeds later clears the raw conflict;
- `requiredResolutionUnits` preserves the **highest confirmed excess observed in the cycle**;
- the reservation universe is retained across source observations;
- a later smaller excess cannot erase consequences that were already created by a larger confirmed conflict;
- if excess grows beyond submitted resolution coverage, the cycle returns to OPEN.

This separates **source clearance** from **operational closure**.

## Resolution outcomes

House OS records only an outcome that a human confirms actually occurred:

- `REASSIGNED_WITHIN_PROPERTY`
- `RELOCATED_EXTERNAL`
- `CANCELLATION_CONFIRMED`
- `SOURCE_CORRECTION_CONFIRMED`
- `OTHER_CONFIRMED`

Each resolution row must identify:

- reservation ID;
- whole accommodation units resolved;
- confirmed outcome;
- evidence/note describing what was actually confirmed.

Resolution coverage must equal or exceed the governed excess and cannot claim more units for a reservation than existed in that conflict set.

## Mutation boundary

W3.11 is **read-only to Cloudbeds**.

House OS does not automatically:

- cancel a reservation;
- move/reassign a reservation;
- relocate a guest;
- refund or charge a guest;
- alter rates;
- release or close Cloudbeds inventory.

Those consequences remain explicit authorized human actions in their systems of record. House OS records and governs the resulting operational truth.

## Verification

Submitting resolution moves the capacity Requirement to `WAITING_VERIFICATION`.

Verification requires all of the following:

1. A fresh LIVE Cloudbeds capacity read.
2. The original confirmed signal is no longer present.
3. No capacity-risk signal remains on the affected date.
4. Explicit reservation outcomes still cover at least the governed excess.
5. The verifier is not the person who submitted the resolution.

Only then may the cycle become VERIFIED.

A stale/fallback capacity snapshot can never close a cycle.

## Published policy

W3.11 source-controls and deterministically projects:

- Standard: `std-capacity-exception` v1
- Checklist: `cl-capacity-exception-resolution` v1

The Standard uses the `CLOUDBEDS_CAPACITY` execution trigger, Management ownership, functional-lead verification, independent verification, no invented deadline and no invented escalation timer.

## Interfaces

The operating interface is `/operations/capacity` and is exposed in desktop and mobile House OS navigation.

The page explicitly separates:

- confirmed governed conflicts;
- unconfirmed capacity risks;
- source freshness/coverage;
- resolution coverage;
- Requirement lifecycle;
- verified historical cycles.

The server-owned API is `/api/operations/capacity`.

## Automatic reconciliation

While House OS is open, the source reconciliation bridge requests a capacity refresh approximately every 60 seconds while the client is visible. Shared refresh leasing prevents multiple open devices from unnecessarily duplicating Cloudbeds reads.

The client never manufactures or writes a confirmed signal; it only requests server reconciliation.

## Closure contract

W3.11 is closed only when:

1. property-level overbooking is proved from uncapped minimum accommodation-unit demand versus physical capacity;
2. room-type confirmation remains conservative in the presence of uncategorized physical units;
3. uncertain unit counts/categories produce capacity risk rather than false confirmation;
4. confirmed conflicts create persistent governed cycles and Requirements;
5. peak confirmed excess is retained through the cycle;
6. source clearance alone cannot close the control;
7. explicit reservation outcomes cover the governed excess;
8. House OS performs no automatic Cloudbeds/payment mutation;
9. resolution submitters cannot self-verify;
10. verification requires a fresh source read, cleared conflict and no same-date capacity risk;
11. verified cycles retain operational history and a reappearing signal creates a new cycle;
12. the capacity Standard/checklist remain deterministic across fresh/stale Tools documents;
13. unit/acceptance tests pass;
14. production build passes;
15. Chromium browser E2E passes;
16. the exact final canonical commit deploys successfully on Vercel.
