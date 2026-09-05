# W3.6 · Turnover / VERIFIED READY

## Purpose

Close the first complete Deeper House turnover loop without allowing software state to outrun physical truth.

The governed chain is:

**Cloudbeds departure / vacant-dirty truth → canonical turnover Requirement → assignment → Cleaning work → SUBMITTED → independent physical inspection → VERIFIED READY → retained evidence and timing**

A turnover is never READY merely because Cleaning says it is complete. `VERIFIED READY` is a release state owned by an authorized independent verifier and tied to an explicit physical acceptance record.

## Physical VERIFIED READY standard

Every individual physical bed must pass all of the following before release:

1. Correct physical bed verified.
2. Fresh fitted linen.
3. Bed properly made.
4. No guest belongings remain.
5. Floor and surfaces clean.
6. Bins emptied.
7. No unacceptable odor.
8. Required amenities and restock complete.
9. Bathroom clean and supplies replenished.
10. No occupancy-affecting defects.
11. Presentation is intentional and guest-ready.
12. A permitted verifier physically checked the bed.

The canonical standard identifier is `TURNOVER_VERIFIED_READY_V1`.

## Authority

- Cleaning may START work and SUBMIT it for inspection.
- Cleaning cannot declare the same bed READY.
- The person who submitted the turnover cannot self-release it.
- Front Desk, General Manager and Owner may verify when their resolved permissions authorize `BED_READY_VERIFY`.
- Verification is by individual physical bed, including beds inside private rooms.

## Hard blockers

`VERIFIED READY` is refused when any of these are true:

- the work is not currently `SUBMITTED`;
- one or more physical acceptance criteria are missing;
- the verifier is the person who submitted the work;
- a wrong-bed / physical-assignment discrepancy remains unresolved;
- an active blocking Maintenance defect is linked to the turnover;
- the request is outside the canonical Cloudbeds turnover Requirement or current operating date;
- the user lacks verification authority.

A non-blocking defect may remain open in Maintenance only when the bed is still safe, clean, functional and presentable and every READY criterion is satisfied.

## Rejection and rework

A verifier may reject only a `SUBMITTED` turnover and must record the failed acceptance criterion or reason. Rejection keeps the same turnover identity and Requirement alive. Cleaning then restarts rework on that same work item and submits it again for independent verification.

## Persisted proof

A successful release persists:

- standard identifier;
- complete criterion set;
- verification timestamp;
- verifier identity;
- canonical turnover / Requirement identity;
- retained work evidence and operational event history.

The Front Desk surface exposes every criterion as an explicit physical check and keeps **Verify ready** disabled until the complete acceptance set is present and no hard blocker exists.

## Timing

The approved arrival-risk ladder remains deterministic:

- more than 3 hours: normal / on track;
- 3 hours or less: attention;
- 90 minutes or less: at risk / manager intervention;
- 30 minutes or less: critical / GM intervention;
- overdue: critical / GM intervention.

Time pressure never weakens the physical READY standard.

## Closure contract

W3.6 is closed only when unit/acceptance tests, production build and browser E2E all pass on the canonical branch and the same commit deploys successfully.
