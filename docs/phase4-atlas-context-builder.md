# Phase 4 — Atlas Context Builder

## Boundary

Phase 4 is a deterministic, read-only assembler for `EVENT_SOCIAL_PERFORMANCE`. It does not call a model, explain causes, recommend actions, classify evidence, or mutate Physics. The canonical implementation is `src/domain/atlas-context.ts`; `src/server/atlas-context-service.ts` reads the existing Event, Phase 2 Evidence, Phase 3 Registry, Standards, and permission authorities.

## Packet and relevance contract

The packet is explicitly typed and bounded into `houseState`, `eventState`, `observations`, `barState`, `physics`, `openPhysicsQuestions`, `standards`, `results`, `temporal`, `missingEvidence`, `conflicts`, `comparables`, `authority`, `diagnosticSkeleton`, `bounds`, and `limitations`. Every included fact, proposition, Standard, result, and comparable has a machine-readable `inclusion` record with a code, detail, and source reference.

Physics relevance requires the current non-retired version, matching property scope, and at least one declared observable in the investigation dependency set. Trust and unrelated Registry domains are excluded. Current-occurrence evidence classifications are bounded to eight per proposition. Observations are bounded to 48, Physics to 12, comparables to five, and Bar facts to eight; `bounds.truncatedSections` reports cuts.

## Evidence, conflicts, and time

The observation contract keeps `OBSERVED`, `DERIVED`, `MANUAL`, `ESTIMATED`, `MISSING`, and `UNKNOWN` distinct. Source state keeps `CURRENT`, `PROVISIONAL`, `LAST_CONFIRMED`, `CLOSED`, `INCOMPLETE`, `UNAVAILABLE`, `MISSING`, and `UNKNOWN` distinct.

Required variable/checkpoint pairs are deterministic. A due pair with no active observation is `MISSING`; an explicit unknown observation is `UNKNOWN`; a future checkpoint is not treated as missing. Scheduled and actual timestamps remain separate, and late observations are marked. Superseded values stay in the packet as inactive history while the replacement is active. Different values, active disagreements, and classifications on superseded evidence become explicit conflict records; no consensus is manufactured.

## Comparables and authority

Comparables use only earlier events from the same explicit recurrence series. When no series exists, they require the same event type and exact normalized title. Every row states selection criteria, one-occurrence sample count, result coverage, period, and limitations. Social similarity is never inferred.

The authority section resolves the requesting user's current role, user-level permission overrides, and property access. It describes available action classes but cannot execute them. Owner/GM and Reception receive the same investigation facts; Reception's unavailable mutation classes remain false and existing endpoints continue to enforce authorization.

## Sample complete packet (abridged)

```json
{
  "schemaVersion": 1,
  "investigation": {"type": "EVENT_SOCIAL_PERFORMANCE", "occurrenceId": "event-current"},
  "serviceDate": "2026-09-21",
  "houseState": {"facts": [{"label": "07:00 house population", "value": "64", "truth": "OBSERVED", "freshness": "CURRENT"}]},
  "barState": {"overallFreshness": "CLOSED", "facts": [{"label": "Bar revenue", "value": "MXN 3200", "truth": "OBSERVED", "freshness": "CLOSED"}]},
  "temporal": {"currentCheckpoint": "AFTER_EVENT", "checkpoints": [{"checkpoint": "EXPECTED_PEAK", "state": "COMPLETE", "observationCount": 5}]},
  "missingEvidence": [],
  "physics": [{"propositionId": "PHYS-SOCIAL-005", "version": 1, "status": "PROPOSED", "confidence": "UNESTABLISHED", "inclusion": {"code": "VARIABLE_DEPENDENCY", "sourceRef": "PHYS-SOCIAL-005:v1"}}],
  "openPhysicsQuestions": [{"code": "OPEN-PHYS-BAR-001", "status": "OPEN"}],
  "diagnosticSkeleton": {"causalConclusion": false, "recommendation": false}
}
```

## Sample incomplete packet (abridged)

```json
{
  "investigation": {"type": "EVENT_SOCIAL_PERFORMANCE", "occurrenceId": "event-current"},
  "barState": {"overallFreshness": "LAST_CONFIRMED", "facts": [{"label": "Bar revenue", "value": "MXN 3200", "freshness": "LAST_CONFIRMED", "limitation": "Date-level only."}]},
  "missingEvidence": [
    {"variableId": "FRAGMENTATION", "checkpoint": "EXPECTED_PEAK", "status": "MISSING", "propositionId": "PHYS-SOCIAL-005", "propositionVersion": 1, "reason": "No active FRAGMENTATION observation exists for the due EXPECTED_PEAK checkpoint/context."},
    {"variableId": "GUEST_INTERACTION", "checkpoint": "EXPECTED_PEAK", "status": "UNKNOWN", "propositionId": "PHYS-SOCIAL-003", "propositionVersion": 1, "reason": "An observation exists for EXPECTED_PEAK, but its value is explicitly UNKNOWN."}
  ],
  "conflicts": [{"kind": "SUPERSEDED_VALUE", "variableId": "FRAGMENTATION", "detail": "A later correction superseded a different recorded value; both provenance records are retained."}],
  "diagnosticSkeleton": {"causalConclusion": false, "recommendation": false}
}
```

## Inspection surface and API

Authenticated users with both `EVENTS_VIEW` and `PHYSICS_VIEW` can request `GET /api/atlas/context?type=EVENT_SOCIAL_PERFORMANCE&occurrenceId=...`. Omitting `occurrenceId` returns a bounded event selector. `/operations/atlas-context` renders the Context Inspector by section; it is a development/management read surface, not a chatbot.
