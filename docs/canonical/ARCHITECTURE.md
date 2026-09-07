# 1. Philosophy and operating architecture

## Purpose

House OS should reduce the amount of routine coordination, memory and status collection carried by individual people. It should not require an ideal employee who never forgets, a manager who personally connects every system, or an owner who becomes the final router for every exception.

The product is neither a replacement PMS nor merely a dashboard. A PMS records reservations and accommodation assignments; a POS records sales and payments; accounting records financial meaning. House OS governs the operational response to that reality: what must happen, who owns the outcome, what proves it, and when additional authority is required.

Hospitality remains human. The system can identify a birthday from an authoritative date of birth, surface it in context and track a promised response. It cannot infer a personal preference, claim a celebration happened, or decide that a paid gesture has been authorized merely because a birthday was detected.

The intended experience is calm, legible and proportionate. Normality should not demand constant management attention. Exceptions should explain the fact, impact, owner, next action and deadline rather than presenting unexplained urgency or routing everything to the CEO.

## Architecture, as implemented versus intended

The deployed baseline is a Next.js/React application with TypeScript domain rules, server route handlers, browser runtime providers, Cloudbeds and Parrot adapters, and dual persistence implementations: local SQLite for development/testing and managed Supabase/PostgreSQL for hosted operation. Managed storage is required by the hosted-storage guard.

The active operating store is substantially **shared JSON documents plus canonical Requirement and operational-event tables**. The initial normalized property/task/room schema also exists, but the read-only database inventory found its core tables empty. It is a schema scaffold, not evidence that the active application already has fully normalized multi-property persistence.

The code contains many Apapacho-specific imports, identifiers and global document scopes. The intended engine/configuration separation is sound; a repeatable multi-tenant product is not yet demonstrated. Today, describe the application as a single-property deployment with a route toward a configurable multi-property engine. Do not describe unproven tenant isolation as completed.

## Shared vocabulary

| Concept | Meaning | Does not mean |
|---|---|---|
| Philosophy | Why the house exists and what human experience the system protects | An executable permission or inferred policy |
| Source fact | A value observed from a named system or identified person, with time and scope | Necessarily fresh, complete, correct, or globally authoritative |
| Sense | A mechanism observing the environment or activity, such as a music-detection device | A conclusion that action is required |
| Observation | A recorded measurement or report with provenance | An automatically verified outcome |
| Signal | A meaningful indication derived from observations/context | Automatically a task, permanent obligation, or confirmed overbooking |
| Standard | A versioned definition of a required condition and governed response | An aspiration or a boolean check mark |
| Requirement | A persistent obligation for an outcome to become true | A transient alert or a duplicate of every UI row |
| Work / task | An action taken toward a Requirement or other permitted operational outcome | Proof the outcome is true |
| Owner | The accountable operating function/person for the current obligation | Every person notified about it |
| Evidence | Identified proof appropriate to the Standard and current demand cycle | Any file name, arbitrary string, or inherited evidence from an old cycle |
| Verification | A permitted actor or explicit system rule accepts the defined outcome | Submission, acknowledgement, attendance, or technical repair alone |
| Exception | A material deviation requiring a governed response | Every event, every guest, or every observation |
| Escalation | Additional intervention required by a defined cause/policy | Automatic transfer of accountability or a rewrite of clocks/history |
| Handover | Transfer of actionable operating state and accepted responsibility | A chat summary that requires finding the previous employee |
| Audit event | Retained record of a transition, actor, reason and relevant linkage | A client-provided story about what happened |
| Programming event | A scheduled hospitality activity with an owner, promise and readiness | A database change event or audit-log record |
| Daily Brief | A dated management projection of relevant facts, risks and obligations | A second database or a substitute for current source truth |

## The operating graph

There is no requirement that every source fact pass through a Signal first. A confirmed checkout can directly create a turnover Requirement under a published rule. A Sense can create observations that never need action. An uncertain capacity signal can remain visible without claiming confirmed overbooking.

The core relationship is:

**Source fact / identified observation + applicable Standard + context → interpreted condition → optional Signal or Exception → Requirement when an obligation exists → owner → work → evidence → verification.**

Response, coverage and arrival clocks run alongside execution. They feed management intervention. Handover, Daily Brief and module views project the same underlying obligations. Audit history records the transitions. Learning studies retained evidence; it does not retrospectively invent facts or rewrite accepted history.

A Signal may resolve, expire, merge, evolve or be superseded as reality changes. A Requirement cannot disappear merely because its original alert is no longer present. It closes, is explicitly cancelled, or receives a governed successor according to its lifecycle. Signal freshness and obligation closure are separate questions.

## Identity and lifecycle

Maintain distinct identifiers for property, physical unit, reservation, guest/person, source observation, operational demand cycle, Requirement, work task, evidence and actor. A room number is a label; it is not sufficient identity for an individual bed. A display name is presentation; it is not verifier identity.

A physical bed can be cleaned several times. The stable physical-unit identifier must survive; each materially new demand cycle must invalidate the inappropriate old readiness proof without erasing the earlier valid inspection. A guest occupying a bed after a valid turnover does not mean that historical turnover never happened. It means current occupancy and historical verification answer different questions.

Requirements retain original creation time and permanent identity through reassignment and refresh. New cycles or supersessions explicitly link to the previous cycle. Changing a room assignment must not transfer readiness, silently reset age, or turn an old verified Requirement into an unrelated new obligation.

## Operating modes

DEVELOPMENT, PILOT and LIVE distinguish experimentation/observation from full operational accountability. Only LIVE should impose the approved live response/accountability consequences. Other modes can expose what would have happened without assigning false staff accountability for development data.

Mode changes need authenticated authority, a recorded effective point and a visible indication. A mode is not a shortcut around security. Fixture endpoints remain restricted even in a test deployment. Development rollover must not erase permanent operating history or make historical simulations appear to be guest incidents.

## Existing W3 contracts

| Workflow | Preserved principle | Remaining assurance needed |
|---|---|---|
| Guest recovery | Operational restoration is separate from explicit guest recovery | Role/object boundaries and all failure paths, not merely happy-path closure |
| Stayover / bathroom | Source condition, Maintenance consequence and physical re-verification are distinct | Durable linkage and independent Maintenance actors |
| Turnover | Cleaning submits; authorized independent inspection releases the individual bed | Stable actor IDs, current cycle, no generic-state or manual-READY bypass |
| Late checkout | Approved time does not prove departure; occupied units cannot be cleaned | Reduced usable cleaning window and current occupancy guards across all views |
| Room move | Pre-arrival reassignment is not proof the former bed was occupied | Repeated moves, source ordering, cycle durability and bounded ledger retention |
| Closing variance | Expected totals come from source; actual counts and evidence come from identified staff | Approved non-zero resolution policy, period/float semantics and independent acceptance |
| No-show | Source dates/status plus explicit guest/payment/inventory outcomes | Truthful status usage; never suppress a review or silently erase unresolved consequences |
| Capacity | Minimum provable unit demand, not guest count or capped occupancy, proves conflict | Source completeness, peak consequence retention, independent clearance and horizon limits |
| Escalation | One deterministic intervention retains every contributing cause | Zoned deadlines, explicit published policy and lifecycle/coverage consistency |

These contracts describe the intended governed behavior and existing implementation direction. They are not a blanket assertion that every boundary was correctly implemented at the baseline.

## Non-goals of this audit

Do not replace the whole application, redesign every module, migrate all historical JSON into new tables, change PMS data, automatically refund/cancel/relocate, install paid infrastructure, or quietly choose disputed service standards. Repair demonstrated technical boundaries and record remaining changes with evidence and a controlled sequence.
