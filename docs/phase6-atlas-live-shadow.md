# Phase 6 — Atlas Live Shadow Mode

## Boundary

Live Shadow Mode is a deterministic, read-only management reasoning layer over the accepted Phase 5 typed Atlas tools. It does not call an AI model, execute an operational action, persist a conversation, create private memory, or write canonical House OS state.

The governing flow is:

`Owner/GM question → authenticated shadow route → Phase 5 typed tools → bounded context → deterministic reasoning projection → recommendation-only response`

The original Phase 5 tool contracts remain unchanged. Production schema and configuration are unchanged.

## Authorization and kill switch

- Only an authenticated `Owner` or `General Manager` can enter Live Shadow Mode.
- The existing per-user Atlas access decision remains required.
- Anonymous, Reception, and other operational roles fail closed.
- `HOUSEOS_ATLAS_ENABLED=false` or `ATLAS_SHADOW_MODE_ENABLED=false` disables the route before authorization or source reads.
- The client cannot supply or spoof a role.

## Typed evidence path

Every response starts with `get_event_context`, then uses the bounded read-only tools appropriate to the accepted Phase 5 surface:

1. `get_event_context`
2. `get_house_state`
3. `get_bar_state`
4. `get_relevant_physics`
5. `get_physics_evidence` for up to three bounded relevant propositions
6. `get_applicable_standards`
7. `get_comparables`
8. `get_missing_evidence`
9. `get_authority_context`

No raw SQL, database export, guest roster, unrestricted read path, or write tool is available to the shadow service.

## Response contract

The response keeps these categories separate:

- facts;
- observations;
- governed House Physics;
- conservative comparables;
- missing evidence;
- interpretation;
- recommendation;
- uncertainty and failure state.

Every material claim carries source, source reference where available, truth/freshness, and observation time where available. `UNKNOWN`, missing, stale, unavailable, and conflicting data are never converted to zero or false consensus.

`actionTaken` is always `false`. Recommendations are management investigations or considerations only.

## Failure behavior

- Missing canonical occurrence/context returns no answer.
- Failed typed tools create a degraded answer that explicitly identifies the failed capability and recommends no operational change from the incomplete path.
- Conflicting evidence creates a degraded answer and recommends reconciliation before attribution or intervention.
- Missing comparables and Physics are explicit limitations rather than fabricated substitutes.
- Bar evidence remains date-level unless canonical event attribution exists.

## Stability

Reasoning is a pure deterministic projection of the bounded context and tool outcomes. A stability key excludes question wording and wall-clock generation metadata; materially equivalent questions in the same intent family over the same state produce the same facts, evidence, recommendation, and key.

## Acceptance coverage

Automated reasoning tests cover all required Phase 6 scenarios:

1. Event/social performance.
2. Bar performance.
3. Missing or incomplete evidence.
4. Conflicting evidence.
5. Valid comparable available.
6. No valid comparable.
7. Relevant House Physics.
8. Insufficient Physics/evidence for causality.
9. Fresh versus stale data.
10. Repeated/paraphrased stability.
11. Owner authorization.
12. General Manager authorization.
13. Unauthorized and anonymous denial.
14. Typed-tool failure/unavailable context.
15. Recommendation-only behavior with zero operational mutations.

Browser acceptance exercises the normal operator page, the API, Owner and General Manager access, Reception and anonymous denial, paraphrase stability, and before/after canonical-state equality around both API and UI questions.
