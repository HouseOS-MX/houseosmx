# House OS · Pending Operating Decisions

These are policy questions intentionally left open. They should be surfaced when reviewing pending House OS information rather than silently guessed in code.

## Resolved · Bed VERIFIED READY acceptance standard

**Status:** Defined and implemented in W3.6.

The exact physical release contract is now canonical as `TURNOVER_VERIFIED_READY_V1`. An individual bed may move from `SUBMITTED` to `VERIFIED READY` only after all twelve physical acceptance checks pass, an authorized independent verifier performs the physical check, no wrong-bed discrepancy remains, and no blocking Maintenance defect is open.

The full acceptance contract lives in `docs/development/W36_TURNOVER_VERIFIED_READY.md`.

## Deeper House priority timing thresholds

**Status:** Partially defined.

Turnover timing is defined: more than 3 hours is normal, 3 hours or less is attention, 90 minutes or less is at risk / manager intervention, and 30 minutes or less or overdue is critical / GM intervention. Time pressure never weakens physical READY acceptance.

Operations still needs to define time-to-deadline behavior for other workflows:
- guest follow-up response thresholds by severity
- event-readiness escalation thresholds before event start
- maintenance response/resolution thresholds by severity

## Escalation matrix

**Status:** Pending operations definition.

For each important Requirement type define:
- how long the owner has before escalation
- who receives escalation level 1
- who receives escalation level 2
- which conditions require immediate manager involvement
- when reassignment is allowed automatically
- when an explicit human override is required

Until defined, the Requirement engine must show escalation as `NOT CONFIGURED` rather than inventing a target. The deterministic turnover arrival-risk ladder is not permission to invent a broader escalation matrix.

## Verification and evidence policy by standard

**Status:** Partially defined.

Turnover VERIFIED READY is now explicitly independent physical verification with a complete acceptance record. House OS also supports self, peer/independent, functional-lead, manager/owner and system verification together with evidence policies such as photo, inspection and functional test.

Operations still needs to confirm the correct verification/evidence policy for standards where it is not already explicit.

## Assignment policy under shared capacity

**Status:** Pending operations definition.

When more than one qualified person is working, define how House OS should choose an owner:
- role/shift only
- area or floor
- current workload
- proximity/route
- skill or certification
- manager-defined priority

The first implementation should remain deterministic and explainable.

## Recurring-condition threshold

**Status:** Pending operations definition.

Define when repeated exceptions stop being treated as isolated incidents and become a root-cause Requirement.

Examples include recurring water-pressure failures, repeated bathroom failures, repeated room defects, and repeated missed operating standards.
