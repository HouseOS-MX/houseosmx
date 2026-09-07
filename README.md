## Canonical architecture and audit

Start with [House OS Canonical Architecture v1](docs/canonical/README.md) and the [Architecture Variance Register](docs/audits/2026-09-05/VARIANCES.md). Candidate corrections are not production deployment or operational acceptance.

# House OS

House OS is a configurable hospitality operating system. The code defines reusable operating primitives; each property defines its own rooms, standards, events, roles, thresholds and workflows; live data determines what requires attention now.

This repository is the first refactored codebase derived from the House OS Level 3.11 prototype.

## Current status

**v0.1 foundation / live integrations in progress**

- Next.js + TypeScript application structure
- Reusable House OS design system
- Apapacho represented as property configuration rather than hard-coded page logic
- Typed domain models for rooms, tasks, outcomes, verification, events, cash and expense classification
- Core operating rules implemented as pure domain functions
- Live Cloudbeds operations integration for reservations, rooms, housekeeping and occupancy
- Cloudbeds financial pulse for posted revenue, collections, refunds and payment mix when Accounting API authorization is available
- Shared House OS work state for housekeeping execution and independent verification
- Initial PostgreSQL/Supabase schema migration
- Integration boundaries documented for Cloudbeds, Parrot and Diamo

The Level 3.11 HTML prototype remains the behavioral reference while modules are migrated into the codebase.

## Run locally

```bash
npm install
npm run dev
```

Then open `http://localhost:3000`.

## Repository

Canonical repository: https://github.com/houseosmx/houseosmx

## Architecture rule

> Code defines capabilities. Properties define standards and workflows. Live data defines what needs to happen now.

See `docs/architecture.md` and `docs/migration-plan.md` before adding new modules.

## Cloudbeds credentials

Operational PMS reads use the server-only `CLOUDBEDS_API_KEY`. The Accounting API uses OAuth/Bearer authentication; prefer `CLOUDBEDS_ACCOUNTING_TOKEN` (or `CLOUDBEDS_ACCESS_TOKEN`) for financial reads. Secrets must never use a `NEXT_PUBLIC_` prefix.

## Expense taxonomy

The complete supplied Level 1 → Level 2 → Level 3 classification is stored in `src/config/expense-taxonomy.ts`. Staff-facing workflows should select Level 3 and derive Level 1/2 automatically. Accounting treatment remains a separate concern from operational classification.

## Frozen prototype

The exact Level 3.11 HTML reference is preserved under `reference/house-os-level-3-11.html`. It is reference material, not the production implementation.
