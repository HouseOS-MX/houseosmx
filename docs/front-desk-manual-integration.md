# Front Desk Manual → House OS Operating Pack

Source: **Front Desk - MGMT · Apapacho** playbook supplied 2026-09-01.

This source is not imported as one executable manual. It is decomposed into the existing House OS backbone:

`SOURCE → STANDARD → REQUIREMENT → WORK → EVIDENCE → VERIFICATION → HISTORY`

## Integration rules

1. A manual sentence is **not automatically policy**.
2. Published House OS Standards override conflicting or older manual prose.
3. Human-only recurring controls become Checklist Builder templates.
4. Conditions that House OS can observe should ultimately create Requirements instead of permanent reminder items.
5. Guest-impact exceptions belong in Guest Care / Front Desk exception queues.
6. Physical bed consequences belong in the existing VERIFIED READY lifecycle.
7. Money procedures are expressed as reconciliation outcomes, not “send a picture to chat” completion.
8. Training/reference information never creates work by itself.
9. Passwords, credentials and personal contact details are excluded from the operating pack.
10. Reservation, payment and rate writes remain human-confirmed until explicit write authority is designed and approved.

## Current pack

### Published checklist templates

- Front Desk opening control
- Front Desk afternoon + handover control
- Front Desk guest arrival control
- Front Desk money closing reconciliation
- Front Desk power-outage response
- Front Desk earthquake response

The shift checklists intentionally remove legacy reminder work that House OS can observe from source systems, such as manually sending occupancy numbers, generating cleaning lists or remembering upgrade checks.

### Draft policy candidates

These are deliberately **DRAFT** and have no executable trigger/config until reviewed:

- Front Desk check-in eligibility
- No-show resolution
- Late checkout resolution
- Reservation capacity exception
- Quiet-hours guest response
- Front Desk closing reconciliation
- Suspected bed-bug containment
- Guest extension eligibility

### Policy conflicts / exclusions

- Legacy `<45%` near-term pricing/upgrade guidance is superseded by the currently published Revenue Inventory Strategy.
- The manual's 8→6 upgrade instruction is source evidence only; current canonical hierarchy is defined by the published Revenue Standard.
- “Guests can always extend” conflicts with behavior-based extension denial language and requires management review.
- Using no-show status to manage review risk must not be encoded; House OS preserves truthful reservation state.
- Promotions/base rates require current system verification and will later be reconciled against Diamo.
- Plain-text credentials are excluded and belong only in an approved credential vault.

### Training

The Front Desk operating pack adds modules covering:

- role purpose + ownership
- check-in and accommodation release
- departures, extensions and physical bed truth
- no-shows and reservation exceptions
- money and closing
- guest care and safety
- bed bugs and infrastructure exceptions
- emergency response
- guest practical knowledge

### Message templates

Manual-derived templates are stored separately from policy. Templates that can imply a charge or reservation consequence require approval.

## Next execution layer

This section is retained as the original integration roadmap. It is not the current implementation status. Current Production now includes canonical Requirements for the implemented source-backed workflows, current-obligation carry-forward, permission-controlled Requirement detail and Handover links.

Handover summarizes relevant current Requirements. It does not copy their facts into a separate shift record. Transfer keeps the original Requirement, clocks, blockers, dependencies, evidence and history, and the outgoing owner remains accountable until explicit acceptance. Missing source coverage is shown as incomplete rather than as an empty, complete handover.

Front Desk drawer blind count remains truthfully unavailable until opening cash, custody, movement, denomination count and reconciliation policy are established. Cash Requests alone do not replace drawer control.

The original roadmap was:

1. Cloudbeds unresolved arrival → No-show Requirement
2. Cloudbeds checked-in departure after checkout → Late-checkout Requirement
3. Cloudbeds assignment continuity signal → Bed-assignment exception
4. True negative capacity → Overbooking exception
5. Room move / early departure / linen use → invalidate bed readiness → Cleaning → verification
6. Guest case “Bed Bugs” → room containment → treatment work → verified reopening
7. Financial close → reconciliation evidence → variance exception

No workflow above should be activated from manual prose alone. Each must bind to a published Standard with explicit policy fields. Where a workflow has since been implemented, its current code, published Standard and canonical Requirement state supersede this roadmap text.
