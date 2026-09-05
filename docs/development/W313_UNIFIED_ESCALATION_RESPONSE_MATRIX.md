# W3.13 — Unified Escalation & Response Matrix

## Purpose

W3.13 does not invent a new escalation ladder. It consolidates the escalation consequences House OS already knows into one deterministic management-intervention decision.

The matrix combines four governed inputs:

1. **Published Standard deadline escalation** — only explicit `Standard.execution.escalation` steps.
2. **Requirement response SLA** — the already-approved acknowledgement/action policy by Requirement priority.
3. **Owner / shift coverage** — whether the required operating function has a viable published on-shift owner.
4. **Turnover arrival risk** — the already-approved >3h / <=3h / <=90m / <=30m / overdue readiness ladder.

## Canonical chain

**Requirement → source/policy clocks → response state → owner coverage → arrival consequence when applicable → unified intervention → acknowledgement/action → retained history**

## Precedence

The highest currently valid consequence wins:

`OWNER > GM > MANAGER > ATTENTION > NONE`

Every contributing cause is retained even when it is not the primary cause. House OS therefore does not hide a response breach merely because an arrival-risk consequence is more severe, or hide a coverage failure merely because a published deadline policy has already escalated farther.

For equal levels, the primary explanation is deterministic:

1. Published deadline policy
2. Turnover arrival risk
3. Response SLA
4. Owner coverage

This precedence changes presentation only; it does not erase the other contributors.

## Owner boundary

**House OS never escalates to Owner merely because time passed.**

`OWNER` can only originate from an explicit published Standard escalation step that names Owner-level intervention. Response SLA, staffing/coverage, and turnover-arrival timing stop at GM unless a future approved operating policy explicitly changes that rule.

## Existing response policy retained

No thresholds were changed in W3.13:

- CRITICAL: acknowledge 5 minutes; meaningful action 10 minutes; breached response routes GM.
- HIGH: acknowledge 10 minutes; meaningful action 15 minutes; breach routes Manager, rising to GM if no meaningful action exists after 30 minutes.
- NORMAL: acknowledge 30 minutes; meaningful action 60 minutes; breach routes Manager.
- LOW: record into action or schedule within 24 hours; breach routes Manager.

## Existing turnover policy retained

No turnover timing thresholds were changed:

- More than 3 hours: normal staff execution.
- 3 hours or less: staff attention; no management escalation yet.
- 90 minutes or less: Manager intervention.
- 30 minutes or less: GM intervention.
- Overdue and not VERIFIED READY: GM intervention.

## Operating-mode boundary

Outside `LIVE` mode, House OS calculates and shows the observed consequence but does not create management accountability. The unified matrix returns `NONE` as the enforced level while retaining `observedLevel` and all contributors.

## Closure contract

W3.13 is closed only when one canonical exact SHA proves:

1. Published deadline escalation, response SLA, owner coverage and turnover arrival risk feed one canonical intervention function.
2. Highest-consequence selection is deterministic.
3. All contributing causes remain visible.
4. Owner escalation cannot be manufactured by response time, coverage or turnover risk.
5. Non-LIVE modes remain observational.
6. Control Queue consumes the unified matrix rather than maintaining its own competing escalation logic.
7. Control Queue exposes intervention source/provenance.
8. Existing W3.5–W3.11 tests remain green.
9. W3.12 hardening tests remain green.
10. W3.13 matrix tests pass.
11. Production build passes.
12. Chromium browser E2E passes.
13. The same exact SHA is successfully deployed on Vercel.
