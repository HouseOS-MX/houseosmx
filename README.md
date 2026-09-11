# House OS

House OS is a configurable hospitality operating system. Code defines reusable operating capabilities; each property defines its standards and workflows; authoritative sources determine what is true now.

## Current Production architecture

Production uses managed Supabase storage with authenticated, permission-controlled House OS workflows. Current Production capabilities include:

- Cloudbeds-backed reservations, guests, occupancy, room/bed assignments, turnover and financial reporting;
- Parrot-backed LIVE and closed-day Bar reporting with explicit completeness and freshness states;
- canonical Requirements, evidence, verification, Guest Care, Front Desk, Housekeeping and Handover;
- governed Payment and Cash workflows with revision checks and retained audit history;
- immutable Daily Brief records and independent 07:00 operational-reporting checkpoints;
- an immutable Apapacho historical-financial reference, kept separate from current financial authority.

Production remains in functional **DEVELOPMENT** operating mode. Current obligations remain operationally visible, while accountability and escalation remain observational until field evidence and pending operating policy are complete.

See [docs/architecture.md](docs/architecture.md) for the canonical Production architecture and current limitations.

## Run locally

```bash
npm install
npm run dev
```

Then open `http://localhost:3000`.

## Repository

Canonical repository: https://github.com/houseosmx/houseosmx

## Architecture rule

> Code defines capabilities. Properties define standards and workflows. Authoritative sources define current facts.

Read `docs/architecture.md`, `docs/migration-plan.md` and the relevant workflow document before changing a source, permission, persistence or verification boundary.

## Source authority

- Cloudbeds operational reads use server-only credentials and remain authoritative for PMS truth.
- Cloudbeds Accounting remains authoritative for posted PMS collection and refund facts where connected.
- Parrot remains authoritative for Bar/POS facts.
- House OS owns its governed Requirements, actions, evidence, verification, Money state, Handover and audit history.
- Historical reporting records never replace current operational authority.

Secrets must never use a public client prefix unless the value is explicitly designed to be public. Preview credentials and synthetic sources must remain isolated from Production.

## Expense taxonomy

The supplied Level 1 → Level 2 → Level 3 classification is stored in `src/config/expense-taxonomy.ts`. Staff workflows select Level 3 and derive Level 1/2. Accounting treatment remains separate from operational classification.

## Frozen prototype

The exact Level 3.11 HTML reference is preserved under `reference/house-os-level-3-11.html`. It is historical reference material, not the Production implementation.
