> **Historical architecture note.** This original document is retained for lineage. The active architecture/audit reference is [Canonical Architecture v1](canonical/README.md). Statements below about browser-only v0.1 storage and property isolation describe earlier intent, not evidence of current implementation or accepted tenancy.

# House OS Architecture

## Product rule

**House OS is a configurable operating engine.**

1. **Code defines capabilities** — Task, Outcome, Verification, Exception, Event, Room State, Guest Promise, Cash Custody, Audit, etc.
2. **Property configuration defines standards and workflows** — Apapacho is one configuration of those capabilities.
3. **Live data defines what needs attention now** — staff actions, Cloudbeds, Parrot, Diamo, guest issues, occupancy, cash movements and operational signals.

This separation is what keeps House OS dynamic after moving from prototype to production code.

## Core operating loop

`Signal → Exception → Owner → Action → Verification → Learning`

A checked box is not the definition of completion. Meaningful work must distinguish:

- action performed;
- desired outcome;
- acceptance criteria;
- evidence;
- verifier;
- verified outcome.

## Application surfaces

- `/app` — role-based staff execution
- `/operations` — property command center
- `/operations/rooms` — living room/bed state
- `/operations/events` — event engine
- `/operations/bar` — bar operating dashboard
- `/operations/money` — payments, cash requests, drawers, petty cash and custody
- `/owner` — owner / financial health

## Property isolation

Every operational record that belongs to a house carries `property_id`. Group-level views aggregate across properties but must not weaken property-level permissions.

Apapacho must never become application logic. Its rooms, hours, event templates, roles, standards and thresholds are configuration/data.

## Integrations

External systems enter House OS through adapters:

- **Cloudbeds:** reservations, guests, room/bed assignment, inventory, rates, PMS transactions.
- **Parrot:** bar transaction source where access permits.
- **Diamo:** revenue/pricing intelligence where access permits.

House OS owns operational execution, evidence, verification, exception state, escalation, handover and organizational memory.

## Money control rule

Every peso has:

**source → custodian → movement → destination**

Payment Request and Cash Request are intentionally different workflows. Cash requests require reconciliation of released cash against receipts plus returned cash. Variance remains an exception until resolved.

## Production boundary

v0.1 still uses browser simulation state. Supabase/PostgreSQL becomes authoritative only after the schema, authentication and row-level access rules are implemented and tested.
