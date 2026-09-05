# W3.7 · Late Checkout Control

## Purpose

Make an authorized late checkout a real operating consequence without allowing House OS to impersonate Cloudbeds.

The governed chain is:

**Cloudbeds scheduled departure → authorized House OS late-checkout decision → stable turnover Requirement → release hold → revised usable turnover window → Cloudbeds departure confirmation → Cleaning → independent VERIFIED READY → retained history**

## Source-of-truth boundary

Cloudbeds remains authoritative for:

- reservation identity;
- assigned physical accommodation unit;
- checked-in / departed state;
- next arrival demand.

House OS is authoritative for:

- who approved the late checkout;
- the explicitly approved release time;
- the operational hold created by that decision;
- Requirement ownership and clocks;
- Cleaning execution;
- independent VERIFIED READY release;
- audit and Approval history.

House OS does not write the late checkout back to Cloudbeds.

## Stable turnover identity

An approved late checkout does not postpone creation of operational awareness. House OS pre-materializes the normal turnover identity:

`turnover-{operating-date}-{physical-cloudbeds-unit-id}`

while the guest remains checked in.

That identity is retained after Cloudbeds later confirms departure, so Requirement age, assignment, evidence and operating history are not reset by the transition from planning to executable work.

## Release states

### `LATE_CHECKOUT_HOLD`

The approved checkout time is still in the future and Cloudbeds shows the guest checked in.

- The turnover exists and is visible.
- Cleaning cannot START, SUBMIT, VERIFY or REJECT it.
- The bed stays outside the executable Cleaning route.
- Same-day arrival risk uses the usable window from approved release to arrival deadline.

### `DEPARTURE_CONFIRMATION_REQUIRED`

The approved checkout time has passed but Cloudbeds still shows the guest checked in.

- Cleaning remains locked.
- The same turnover identity remains alive.
- Front Desk receives a departure-reconciliation obligation.
- House OS does not infer that the guest left merely because the approved time passed.

### `RELEASED`

Cloudbeds confirms the physical stay has ended.

- The same turnover identity becomes executable.
- Cleaning may START under normal authority/assignment rules.
- The existing W3.6 VERIFIED READY contract applies unchanged.

## Risk calculation

For a same-day arrival, House OS evaluates the usable turnover window rather than simply `arrival - now` when an active future release exists:

`usable turnover minutes = next-arrival deadline - max(now, approved departure release)`

The existing approved thresholds remain unchanged:

- more than 3 hours: on track;
- 3 hours or less: attention;
- 90 minutes or less: at risk;
- 30 minutes or less: critical;
- overdue: critical.

A late checkout therefore makes risk visible earlier without authorizing Cleaning to enter an occupied bed.

## Authority and write boundary

Late-checkout approval, reversion and departure contact are server-owned at:

`POST /api/front-desk/late-checkout`

The generic shared-state endpoint is read-only for changes to `frontdesk-late-checkout-YYYY-MM-DD` scopes. This prevents a client from bypassing:

- `LATE_CHECKOUT_APPROVE` permission;
- canonical current Cloudbeds departure validation;
- central Approval provenance;
- audit history;
- turnover release consequences.

## Housekeeping hard gate

`POST /api/housekeeping/work` rejects all turnover transitions while `workReleased === false`.

This is intentional defense in depth: a stale or manipulated client cannot make an occupied/held turnover executable merely by exposing a button.

## Closure contract

W3.7 is closed only when:

1. active approved late checkout creates the stable turnover in hold state;
2. usable same-day turnover risk reflects the approved release time;
3. expired hold requires Front Desk departure confirmation rather than inferred departure;
4. Cloudbeds-confirmed departure releases the same turnover identity;
5. generic shared-state writes cannot bypass the canonical late-checkout API;
6. Housekeeping cannot execute a held turnover;
7. unit/acceptance tests pass;
8. production build passes;
9. Chromium browser E2E passes;
10. the exact final commit deploys successfully.
