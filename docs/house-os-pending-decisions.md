# House OS · Pending Operating Decisions

These are policy questions intentionally left open. They should be surfaced when reviewing pending House OS information rather than silently guessed in code.

## Bed VERIFIED READY acceptance standard

**Status:** Pending operations definition.

Define the exact physical acceptance checklist required before an individual bed can move from `SUBMITTED` to `VERIFIED READY`.

Current authority policy is already defined:
- Reception / Front Desk may verify individual beds for now.
- General Manager and Owner may verify individual beds.
- Cleaning may complete and submit work but cannot declare a bed READY.
- Verification is always by individual bed, including private rooms.
- Any unresolved wrong-bed / physical assignment discrepancy blocks the affected physical unit from READY until Front Desk reconciles it.

Do not invent or hard-code the final acceptance criteria until Operations confirms them.

## Deeper House priority timing thresholds

**Status:** Pending operations definition.

House OS can already interpret recorded severity into `NORMAL`, `ATTENTION`, `AT_RISK`, and `CRITICAL`. Operations still needs to define when time-to-deadline changes priority for specific workflows.

First required definitions:
- turnover risk thresholds before check-in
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

Until defined, the Requirement engine must show escalation as `NOT CONFIGURED` rather than inventing a target.

## Verification and evidence policy by standard

**Status:** Partially defined.

House OS already supports self, peer/independent, functional-lead, manager/owner and system verification together with evidence policies such as photo, inspection and functional test.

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
