# Migration from Level 3.11 Prototype — historical plan

**Status:** Superseded as a current implementation checklist. Production has completed the managed-storage migration and implements the primary Cloudbeds, Parrot, Front Desk, Housekeeping, Handover, Guest Care and Money operating paths. Use `docs/architecture.md` and `docs/house-os-v1-completion-checklist.md` for current Production behavior and readiness.

Level 3.11 remains frozen reference material. The phases below record the original migration sequence; they are not current open requirements.

## Phase 1 — Foundation (this repository)

- Next.js + TypeScript
- design primitives
- property configuration
- domain types and rules
- simulator
- PostgreSQL/Supabase schema
- Git/version history

## Phase 2 — First real operating loop

Productionize:

`Cloudbeds departure → room turnover → evidence → independent inspection → READY → arrival`

This proves users, rooms, tasks, outcomes, evidence, verification, exceptions and live updates.

## Phase 3 — Operational modules

1. Guest Care + Maintenance
2. Handover + recurring work
3. Event Engine
4. Bar Dashboard
5. Money Control
6. Owner Intelligence

## Phase 4 — Integrations

1. Cloudbeds
2. Parrot
3. Diamo

Integrations must be server-side. API secrets never belong in browser code or committed `.env` files.

## Release flow

`feature branch → tests → staging → approval → main/production`

No future production release should require creating a copied `house-os-level-X.html` application.
