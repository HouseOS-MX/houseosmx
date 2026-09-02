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

These are system defaults for interpreting existing recorded severity/state. Operational timing thresholds by workflow remain pending definition.

## Automation Console

The current console lives at:

`/operations/automation`

It shows the active Requirement set ordered by operational priority and explicitly lists any definitions House OS still needs before deeper automation can become fully closed-loop.

## What is intentionally not automated yet

The first version is read-only and interpretive. It does not yet automatically reassign work, send escalations or declare outcomes successful.

Those behaviors require Operations to define:

1. exact acceptance standards by workflow
2. priority timing thresholds by workflow
3. escalation timing and target roles
4. verification/evidence rules where not already configured
5. assignment policy when multiple qualified people are available
6. manager override conditions
7. recurring-condition threshold for root-cause escalation

## First closed-loop workflow

Turnover should be the first complete deeper-House implementation.

Target chain:

**Cloudbeds departure → turnover requirement → assignment → cleaning → submission → independent verification → VERIFIED READY → escalation if threatened → timing captured for learning**

The principal blocker is the final physical VERIFIED READY acceptance standard.

## Design rule

House OS may automate execution only from a defined standard or explicit recorded fact.

When a standard is missing, House OS must expose the missing definition rather than silently guessing it.
