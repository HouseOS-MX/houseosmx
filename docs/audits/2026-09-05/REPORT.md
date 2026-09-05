# HOUSE OS — Architecture Audit

**Baseline:** `303b74492d7805d602977c2b8f2dfe3a66912fae` · **Correction branch:** `audit/canonical-architecture-v1`.

## Executive finding

House OS has a substantial, functioning operating implementation. The earlier green W3 gate did not establish that the whole architecture was secure, consistently permissioned, race-safe or fully tested. This audit found material gaps behind that green result. The correct response is to preserve the useful implementation, repair demonstrated boundaries, and record what is still unproven—not call the product complete or start a wholesale rewrite.

The canonical reference now covers the requested architecture, laws, data ownership, design/module contracts, intelligence, integrations, decision register, developer workflow, QA and roadmap. It deliberately distinguishes intended behavior, as-built evidence and acceptance. It is a living **v1 candidate**, not a retrospective certification of every earlier decision.

## What was examined

The initial captured source contains **528 tracked files**. The current inventory maps **82 API route files** and **47 page files**. This is a repository-wide inventory plus risk-weighted deep review of permission expansion, API boundaries, shared mutation, task/turnover evidence, source ordering, Requirement persistence, time/escalation, client state and CI. It is not a formal line-by-line proof of all files.

Additional read-only evidence came from the connected Supabase schema/migration inventory, its actual shared-document write function and security advisor. Existing House OS presentation/ethos artifacts were retrieved from the user's Library. The full historical sixty-decision record was not recovered; missing approval is explicitly recorded rather than fabricated.

No guest reservation, payment, PMS state or production database record was modified by the audit. Local tests use isolated synthetic records. Production remains at the baseline until a separate recorded rollout.

## Most consequential findings

1. A directory/view permission could become administrative/execution authority through compatibility expansion. Some data routes lacked adequate permission checks; Revenue Opportunities lacked authentication entirely.
2. Generic shared snapshots could bypass the intended command and verification model. The old browser tests themselves wrote forged VERIFIED outcomes and evidence.
3. Independent verification relied too heavily on display names or caller state. Stable authenticated actor identity and current-cycle evidence need to be server-owned.
4. The managed database's first-write compare-and-swap path could allow simultaneous creators to overwrite one another. Requirement upsert identity behavior differed between managed and local persistence.
5. Future deadlines and repeated/out-of-order room assignments exposed inconsistent clock/cycle handling. Room-level matching could suppress another physical bed's readiness obligation.
6. Client projections, partial shared writes and stale cache behavior needed a boundary distinct from command authority. A passing component test did not prove cross-device or cross-user safety.

See the [32-entry variance register](VARIANCES.md) for evidence, correction, residual risk and responsible role. JSON and CSV versions are included for tracking.

## Corrections prepared

The isolated candidate adds server action/property authorization to identified read routes; removes read-to-write permission expansion; checks effective administration privileges and superior-account changes; makes protected shared scopes immutable through generic transport; introduces canonical authenticated task execution; binds evidence registration to task/property/uploader/cycle; enforces staged money and Maintenance changes; protects published policy/person linkage; improves account/bootstrap/login guards; fixes repeated/older source moves, exact-bed matching and occupied-turnover execution; rejects ambiguous/future deadline escalation; and separates client projection from explicit accepted writes.

Migration 0017 adds initial-write serialization and managed Requirement identity protection. **It has not been applied to the connected production database.** A tested migration file is not an applied migration.

The dependency proposal locks the browser-test runner and uses a patched PostCSS range without downgrading existing safe transitive versions. The generated clean dependency evidence returned zero reported npm vulnerabilities and a valid dependency tree. That result does not prove the application has no security defects.

## Proof so far

Baseline: 71 unit/acceptance files, 363 tests, five browser scenarios. A dedicated six-case reproducer failed all six tests against the baseline. At the latest local candidate check, 77 files and 427 tests passed, including 64 tests beyond the original suite; typecheck passed. A production build was produced locally. Browser and disposable PostgreSQL results are recorded in the final verification record/CI rather than guessed here.

The revised browser scenarios no longer obtain green by forging shared verification. They call real authenticated commands with different actor accounts and explicitly assert denial of the old bypasses. Browser test storage/source configuration is isolated from production credentials. The database regression is intentionally scoped to the migration's affected schema subset.

## What is still not closed

Durable multi-store event delivery, full object/DTO minimization, manual READY versus independently verified physical release, complete repeated demand-cycle retention, all deadline producers and action-clock atomicity, concurrent administrator changes, financial acceptance policy, privileged account assurance, tenant isolation, deployment protection/restore drills and contextual module/a11y/performance acceptance remain explicitly open or bounded.

Some of these are P1 release barriers, not cosmetic improvements. Therefore **the audit does not justify claiming “all structural work is finished” or “v1 production-ready.”** The earlier overall percentages were estimates, not evidence-based completion measures. The new roadmap uses named gates and acceptance stages instead.

## Recommended release treatment

Keep this candidate isolated for review and exact-source CI. Do not promote a preview connected to live mutable production credentials. Prioritize the P0 authority closures and additive persistence migration through a controlled, reversible rollout. Resolve the P1 physical-truth, event-delivery and operational-policy barriers before unrestricted live use or commercial repetition. Use a limited operational pilot alongside—not only after—the module completion pass.

## Security advisor interpretation

The connected database reported INFO notices for RLS-enabled tables with no client policies; this matches the deliberately server-only design and is not a reason to grant public access. See [Supabase's explanation](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy). It also reported public-schema `citext`; review a dependency-aware migration using [the extension warning guidance](https://supabase.com/docs/guides/database/database-linter?lint=0014_extension_in_public). No production DDL was performed to clear either notice.

## Source ledger

Repository references are pinned to the baseline; candidate correction paths are visible in the reviewed diff. Core design references: `docs/architecture.md`, `docs/house-os-v1-completion-checklist.md`, W3.6–W3.13 development contracts, actual domain/services/routes and Actions logs. Library references: *House OS — Honor Human Reality v7*, *Built for Humans v6*, and the *Apapacho/Kuxan CEO Operating Directive*. Illustrative presentation values are not operational facts.

Audit evidence artifacts: initial source capture #9978191748; baseline locked dependencies #9978251322; proposed patched dependencies #9978657966. No secret values or customer records are included in this report. Binary dependency archives are internal reproducibility material, not part of the user-facing documentation package.
