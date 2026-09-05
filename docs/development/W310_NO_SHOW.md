# W3.10 · No-Show

## Purpose

Close the no-show loop without allowing House OS to invent arrival truth, charge a guest automatically, release inventory automatically, or rewrite Cloudbeds/Hostelworld status for an unrelated purpose.

The governed chain is:

**Cloudbeds reservation truth → explicit / objectively overdue non-arrival → one-night or multi-night path → guest contact + payment + inventory + truthful reservation outcomes → published No-show Standard → functional-lead verification → retained history**

## Source-of-truth boundary

Cloudbeds is authoritative for:

- reservation ID and guest identity;
- reservation status;
- check-in and check-out dates;
- whether the reservation is explicitly marked no-show;
- whether the guest later appears as checked in, checked out or cancelled.

House OS is authoritative for:

- the governed no-show case;
- the derived one-night / multi-night classification;
- contact outcome and supporting note;
- the recorded payment consequence;
- the recorded inventory consequence;
- the truthful reservation outcome selected by Front Desk;
- Requirement ownership, verification and history.

House OS does not write a charge, cancellation, no-show status, or inventory release back to Cloudbeds in W3.10.

## Detection policy

A no-show source condition exists when either:

1. Cloudbeds explicitly reports `no_show` / equivalent status; or
2. the reservation check-in date has passed and the reservation is not checked in, checked out or cancelled.

There is no invented same-day hour cutoff for potential no-shows.

Checked-in, checked-out and cancelled reservations are excluded from new no-show detection.

## One-night / multi-night classification

The path is calculated only from authoritative Cloudbeds check-in and check-out dates:

- exactly one night → `ONE_NIGHT`;
- more than one night → `MULTI_NIGHT`;
- missing or invalid dates → `UNDETERMINED` and final resolution is blocked.

House OS does not guess stay length.

## Consequence boundary

The Front Desk no-show workbench requires explicit recording of four outcomes before the source case can be submitted for verification:

- guest contact outcome;
- payment outcome;
- inventory outcome;
- truthful reservation outcome.

If an authorized charge was attempted, a concrete authorization/payment outcome note is required. House OS itself does not perform or approve that charge.

The existing approved one-night and multi-night message templates remain message support only and require their existing approval conditions. W3.10 never auto-sends them.

## Source changes do not silently close the case

Once House OS detects a no-show and opens governed work, a later Cloudbeds status change does not silently erase the case.

The source observation may update, but the case remains open until Front Desk explicitly records the consequences. This protects payment, inventory and contact context from disappearing simply because somebody changed reservation status.

A completed no-show resolution is also not automatically reopened merely because Cloudbeds truthfully remains `no_show`.

## Verification

Submitting the structured no-show resolution changes the source case to resolved and projects the published `std-frontdesk-noshow` Requirement into `WAITING_VERIFICATION`.

The live Standard requires `FUNCTIONAL_LEAD` verification. A no-show is therefore not self-verified by the operator who records the consequences.

No-show cases are deliberately excluded from the generic Guest Recovery lifecycle: a no-show resolution is not equivalent to saying a guest was `RECOVERED`.

## Write boundary

No-show cases are source-owned:

- generic Guest Care cannot create a manual `No-show` case;
- generic Guest Recovery actions cannot resolve a no-show;
- resolution writes occur through `POST /api/front-desk/no-show`;
- the endpoint validates the structured outcomes server-side, updates the shared House state, records durable history and reconciles Requirements.

## Audit history

Each submitted resolution records a durable operational event containing:

- reservation and guest;
- detection kind and booking path;
- current Cloudbeds source status;
- contact outcome;
- payment outcome;
- inventory outcome;
- truthful reservation outcome;
- final resolution note;
- submitter and timestamp.

## Closure contract

W3.10 is closed only when:

1. explicit Cloudbeds no-show status generates source truth without an invented clock cutoff;
2. objectively overdue non-arrivals are detected only after the check-in date has passed;
3. checked-in, checked-out and cancelled reservations are excluded from new detection;
4. one-night / multi-night classification comes only from Cloudbeds dates;
5. missing stay dates fail closed rather than guessing;
6. contact, payment, inventory and reservation outcomes are all explicit before submission;
7. House OS never auto-charges, auto-cancels, auto-releases inventory or performs unrelated status manipulation;
8. source changes do not silently erase unresolved governed work;
9. a resolved no-show does not reopen simply because Cloudbeds truthfully remains no-show;
10. generic Guest Care / Guest Recovery cannot bypass the dedicated no-show control;
11. the published No-show Standard receives the case and requires functional-lead verification;
12. durable audit history is retained;
13. unit/acceptance tests pass;
14. production build passes;
15. Chromium browser E2E passes;
16. the exact final commit deploys successfully.
