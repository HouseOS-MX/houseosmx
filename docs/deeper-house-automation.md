# House OS · Deeper House Automation

## Purpose

The deeper House automation layer exists to convert recorded operating truth into explicit work requirements without inventing operating policy.

The core chain is:

**STATE → INTERPRETATION → REQUIRED OUTCOME → OWNER → WORK → VERIFICATION → ESCALATION → LEARNING**

The Overview is responsible for situational awareness. The deeper House is responsible for translating that awareness into controlled outcomes.

## What is implemented now

House OS now has a deterministic Requirement engine that reads existing House state and derives active required outcomes from:

- unresolved operational exceptions
- unresolved tasks
- controlled room states that are not READY/OCCUPIED/UNKNOWN
- guest follow-ups explicitly marked DUE
- event preflight items marked AT_RISK or BLOCKER
- standard audits marked DUE, IN_PROGRESS or FAILED
- canonical Cloudbeds turnover truth

Every Requirement includes:

- source and source reference
- required outcome
- current owner when known
- owner role when known
- deadline when already defined
- priority: NORMAL / ATTENTION / AT_RISK / CRITICAL
- current execution state
- linked task when one exists
- verification policy when one exists
- evidence policy when one exists
- dependency placeholder
- escalation configuration state
- reason the Requirement exists
- operating definitions still missing

The engine deliberately does **not** make up deadlines, escalation targets, evidence rules or acceptance criteria that have not been defined by Operations.

## Current priority logic

The initial deterministic logic uses truth already represented in House OS:

- CRITICAL exception → CRITICAL Requirement
- HIGH exception → AT_RISK Requirement
- MEDIUM exception → ATTENTION Requirement
- LOW exception → NORMAL Requirement
- event BLOCKER → CRITICAL Requirement
- event AT_RISK → AT_RISK Requirement
- rejected task → AT_RISK Requirement
- overdue task → AT_RISK Requirement
- submitted task awaiting verification → ATTENTION Requirement
- normal unresolved task → NORMAL Requirement

Turnover additionally has a defined arrival-risk ladder: more than 3 hours is normal, 3 hours or less is attention, 90 minutes or less is at risk, and 30 minutes or less or overdue is critical. Other workflow timing thresholds remain pending where Operations has not defined them.

## Automation Console

The current console lives at:

`/operations/automation`

It shows the active Requirement set ordered by operational priority and explicitly lists any definitions House OS still needs before deeper automation can become fully closed-loop.

## What is intentionally not automated yet

House OS does not automatically invent reassignment or general escalation behavior. Those behaviors still require Operations to define, where applicable:

1. priority timing thresholds for workflows other than the defined turnover ladder
2. escalation timing and target roles
3. verification/evidence rules where not already configured
4. assignment policy when multiple qualified people are available
5. manager override conditions
6. recurring-condition threshold for root-cause escalation

## First closed-loop workflow · Turnover

W3.6 closes the governed physical turnover release loop:

**Cloudbeds departure / vacant-dirty truth → turnover Requirement → assignment → Cleaning → SUBMITTED → independent physical inspection → VERIFIED READY → retained evidence and timing**

The previous blocker — the physical VERIFIED READY acceptance standard — is now resolved as `TURNOVER_VERIFIED_READY_V1`.

A bed cannot become VERIFIED READY unless all physical acceptance checks are recorded, an authorized independent verifier releases it, no wrong-bed discrepancy remains, and no blocking Maintenance defect is open. Time pressure never weakens this standard.

Broader automatic escalation routing remains separate from physical turnover closure and must not be guessed from the arrival-risk ladder alone.

## Design rule

House OS may automate execution only from a defined standard or explicit recorded fact.

When a standard is missing, House OS must expose the missing definition rather than silently guessing it.
