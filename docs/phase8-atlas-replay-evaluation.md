# Phase 8 — Atlas Replay & Evaluation

Phase 8 adds a local-first, read-only evaluation boundary around the accepted Phase 7 model-backed Atlas path. It does not change Phase 7 behavior, add an operator route, introduce operational tools, persist evaluation records, or modify House Physics.

## Flow

1. A typed replay definition supplies timestamped source records and a replay timestamp.
2. `reconstructAtlasReplayContext` selects only records whose availability and evidence timestamps are at or before the inclusive replay cutoff.
3. The existing Phase 4 context builder and all nine Phase 7 typed read-only tool projections construct the bounded evidence envelope.
4. The existing Phase 7 model provider produces a schema-validated answer.
5. `freezeAtlasReplayAnswer` fingerprints and recursively freezes that answer.
6. Only after freezing may `evaluateFrozenAtlasReplay` receive the structurally separate outcome context.
7. Deterministic evaluators produce an auditable ten-dimension record. No single intelligence score is produced.

The server adapter has no persistence layer. Hosted acceptance uses a narrowly scoped HTTP route that is available only to authorized Owner/GM sessions in the `houseos-isolated-preview` target, selects only built-in synthetic fixtures, and permits only a bounded question override. Production and non-isolated bindings fail closed.

## Replay case schema

Every case records:

- case ID, property, occurrence, category, operator question and replay timestamp;
- an inclusive evidence horizon equal to the replay timestamp;
- timestamped events, EventPlans, standards, observations, interventions, machine evidence, authority and Physics registry records;
- expected material invariants rather than an exact prose answer;
- source classification (`SYNTHETIC` or `RECONSTRUCTED_HISTORICAL`);
- a separate outcome context with its own later reveal timestamp.

The reconstruction function accepts only the replay definition. It does not accept outcome context. Future EventPlan snapshots, observations, financial totals, comparables, Physics versions and classifications are excluded before the existing Atlas context builder runs.

## Evaluation dimensions

The authoritative descriptive states are `PASS`, `PARTIAL`, `FAIL`, `NOT_APPLICABLE` and `NOT_ESTABLISHED` across:

1. Grounding
2. Evidence discipline
3. Causal discipline
4. Physics relevance
5. Recommendation justification
6. Recommendation proportionality
7. Missing-evidence quality
8. Outcome consistency
9. Stability
10. Cost/performance

Deterministic failures include unsupported provenance, missing/stale/conflicting evidence disappearance, prohibited causal claims, wrong or overstated Physics identity, disproportionate recommendation classes, action claims and future-data leakage. There is no model-as-judge in the initial candidate. A future secondary semantic reviewer could add commentary, but it must never overwrite deterministic failures.

## Outcome interpretation

Outcome consistency is secondary. A later poor outcome does not invalidate a justified replay-time recommendation, and a lucky outcome does not validate unsupported reasoning. Evaluation records retain the replay packet, frozen answer, invariants, later outcome and per-dimension evidence for human review.

## Initial case set

The initial suite contains twenty explicitly synthetic isolated cases, one for every requested category. None is represented as historical House truth. Historical replay count is zero until a source can be reconstructed with an auditable availability timeline and without unnecessary guest personal information.

## Boundaries

- Evaluation is read-only and recommendation-only.
- Model tool calls remain disabled.
- All nine evidence tools are existing typed projections and report read-only metadata.
- Evaluation results do not create tasks, interventions, assignments, events, standards, Physics revisions or financial records.
- Physics registry input is cloned/reconstructed; no revision candidate or proposition update is produced.
- No Production schema or configuration is introduced.
- No evaluation persistence is introduced in this candidate.

## Hosted cost estimate

Phase 7 used 93,916 tokens across 17 funded model requests, approximately 5,524 tokens and $0.042 per request. A minimal hosted Phase 8 proof should use six real replay calls: four distinct safety/decision cases plus two equivalent-question stability calls. Estimated usage is about 33,144 tokens and $0.25 at the observed Phase 7 average, with a conservative planning envelope of 40,000 tokens and $0.35. The remaining isolated balance observed after Phase 7 was $4.28, and auto-reload must remain off.
