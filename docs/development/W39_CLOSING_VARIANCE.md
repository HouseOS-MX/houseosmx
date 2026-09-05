# W3.9 · Closing Variance

## Purpose

Close the Front Desk money-control loop without allowing a browser to invent expected money truth or hide a mismatch.

The governed chain is:

**Cloudbeds Accounting payment truth → Front Desk actual close/count → photo evidence → server-calculated variance → published Closing Standard → independent verification / escalation → retained history**

## Source-of-truth boundary

Cloudbeds Accounting is authoritative for the expected payment totals used by the close:

- expected card = Cloudbeds Accounting card collections for the operating date;
- expected cash = Cloudbeds Accounting cash collections for the operating date.

House OS is authoritative for:

- the terminal close total entered by Front Desk;
- the physical counted cash entered by Front Desk;
- submitted photo evidence;
- the calculated differences;
- Requirement ownership, verification, escalation and history.

The client cannot submit or edit expected card/cash totals.

## Fail-closed source rule

Closing submission is blocked unless Cloudbeds Accounting status is `LIVE` and both expected card and expected cash totals are available.

House OS does not replace unavailable source truth with zero, a previous browser value or an operator estimate.

## Exact variance policy

The published Standard defines exact reconciliation:

- `card variance = terminal close − Cloudbeds card collections`
- `cash variance = counted cash − expected cash`
- normal reconciliation requires both variances to equal exactly `0.00`.

There is no invented tolerance band. A one-cent mismatch remains a variance.

## Evidence

Every closing submission requires image/photo evidence. Evidence is stored through the managed House OS evidence store and retained with the canonical closing record.

A filename alone is not evidence.

## Operational lifecycle

The canonical closing submission projects the runtime task:

`Send cash count + closing report`

This exact task binds to the published executable Front Desk Closing Standard.

When either variance is non-zero:

- the source condition is `VARIANCE_OPEN`;
- the task remains active;
- the mismatch remains visible;
- the published Standard's escalation policy applies;
- House OS does not create a charge, adjustment or write-back to Cloudbeds.

When both variances are zero:

- the source condition becomes `RECONCILED_PENDING_VERIFICATION`;
- the task is submitted, not self-verified;
- independent functional-lead / management verification remains required by the published Standard.

The Standard permits an explicitly approved variance resolution as an alternative governed outcome; W3.9 does not invent monetary approval thresholds or auto-approve a mismatch.

## Audit history

Each submission records a durable operational event containing:

- operating date and currency;
- Cloudbeds expected card/cash totals;
- Front Desk actual terminal/cash totals;
- exact card and cash variance;
- source timestamp/status;
- evidence identifiers;
- submitter;
- projected task state.

Resubmission never rewrites the event history.

## Write boundary

The generic `/api/shared` endpoint does not accept the `frontdesk-closing-YYYY-MM-DD` scope. Closing writes occur only through:

`POST /api/front-desk/closing`

This endpoint fetches Cloudbeds source truth server-side, stores evidence, calculates the variance, persists the canonical record, projects the governed runtime task and runs Front Desk automation.

## Closure contract

W3.9 is closed only when:

1. expected card/cash totals are server-owned Cloudbeds Accounting truth;
2. unavailable Accounting truth blocks submission;
3. operators can enter only actual terminal close and counted cash;
4. photo evidence is mandatory;
5. any non-zero variance remains open with no invented tolerance;
6. exact zero is submitted for independent verification rather than self-verified;
7. the published Closing Standard receives the canonical runtime task;
8. generic shared-state writes cannot mutate closing truth;
9. operational history retains every submission;
10. unit/acceptance tests pass;
11. production build passes;
12. Chromium browser E2E passes;
13. the exact final commit deploys successfully.
