# D2 SAVE_READY contract audit

Base: 8bd4c8c5addadd9873036dd11b66696f7bddd570. Read-only local source audit; no Preview or Production access.

44 persisted candidate fields; 21 distinct cross-layer gaps (grouped by contract surface, not counted per occurrence).

## Authoritative sources

D1 domain createPhysicsLearningCandidate; store createLearningCandidate/target/reference validation; API enum parsing; applied migrations 0019, 0020, 0021. Applied migrations remain immutable. The exact hosted rejection belongs to the Atlas proposal adapter, not the SQL trigger: D1 permits empty review arrays.

## Complete mismatch inventory (before implementation)

1. Confounders: [] accepted by analysis/frozen parser, rejected by Atlas adapter; required findings were omitted from uncertain-claim extraction.
2. Missing evidence: [] accepted by frozen parser, rejected by adapter.
3. Alternatives: [] accepted by frozen parser, rejected by adapter.
4. Missing variables: absent from frozen package, required nonempty by adapter.
5. Counterexamples: boilerplate substitutes for an explicit evaluated review.
6. Selection bias: generic bias string does not establish this required review.
7. Survivorship bias: generic bias string does not establish this required review.
8. Temporal stability: absent from frozen package.
9. Source completeness: absent from frozen package.
10. Independence: policy boilerplate does not prove an evaluated review.
11. Proposed statement: absent; required for NEW/REVISE/CHALLENGE and invented during Save.
12. Proposed conditions: absent; model may replace bounded conditions during Save.
13. Proposed confidence: absent; nullable enum may be invented during Save.
14. Proposed status: absent; nullable enum may be invented during Save.
15. Observation window: absent; required ordered timestamps at/before cutoff.
16. Pattern class: absent; repetition must not silently become independence.
17. Proposal reason: absent; required nonblank.
18. Atlas analysis/critique and contradiction/ambiguity reviews: not frozen as complete persistence metadata.
19. Actor display name/creator metadata: only ID/role frozen; full creator identity not bound.
20. Payload types/empty/null/omission: adapter filters malformed lists and coerces object shapes; domain types do not enforce SQL enums/UUIDs.
21. Readiness and integrity: ACTIVE does not imply a D1-valid complete payload; no pre-Save shared dry validation or sealed payload.

## Field matrix

A = validated analysis; B = legacy frozen package; C = legacy proposal payload; D = authoritative persisted contract. “Server” means generated/authenticated, never model supplied. Omission is an input rule; stored columns always exist. Nullable optional text normalizes blank to null. No D1 field requires an explicit none-found result; the D2 adapter additionally requires nonempty review arrays.

| Field | A | B | C | D: type/state | Persisted required | Empty | Null | Input omission | Explicit none-found required by D1 | Rule / classification |
|---|---|---|---|---|---|---|---|---|---|---|
| id | Server | Server / implicit | Server | uuid | YES | NO | NO | YES (default/server) | NO | Server-owned metadata; MATCH; SQL UUID syntax/FK |
| property_id | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | text | YES | NO | NO | NO | NO | PROVENANCE_DEPENDENT |
| proposed_action | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | text NEW/REVISE/CHALLENGE/RETIRE/NO_CHANGE | YES | NO | NO | NO | NO | PROVENANCE_DEPENDENT |
| target_proposition_id | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | uuid | NO / conditional | NO | YES | YES (default/server) | NO | ACTION_DEPENDENT: NEW forbids both; all other actions require both, exact same-property version/proposition; SQL UUID syntax/FK |
| target_version_id | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | uuid | NO / conditional | NO | YES | YES (default/server) | NO | ACTION_DEPENDENT: NEW forbids both; all other actions require both, exact same-property version/proposition; SQL UUID syntax/FK |
| proposed_statement | Absent / not required | Absent | Model supplied at Save | text | NO / conditional | blank → null | YES | YES (default/server) | NO | ACTION_DEPENDENT: NEW/REVISE/CHALLENGE require nonblank; RETIRE/NO_CHANGE nullable |
| proposed_conditions | Absent / not required | Absent | Model supplied at Save | jsonb | YES | YES | NO | YES (default/server) | NO | MISSING_CONTRACT |
| proposed_confidence | Absent / not required | Absent | Model supplied at Save | text UNESTABLISHED/EMERGING/SUPPORTED/STRONG | NO / conditional | NO | YES | YES (default/server) | NO | MISSING_CONTRACT |
| proposed_status | Absent / not required | Absent | Model supplied at Save | text PROPOSED/TESTING/SUPPORTED/CONTESTED/RETIRED | NO / conditional | NO | YES | YES (default/server) | NO | MISSING_CONTRACT |
| source_cutoff | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | timestamptz | YES | NO | NO | NO | NO | PROVENANCE_DEPENDENT |
| source_fingerprint | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | text | YES | NO | NO | NO | NO | PROVENANCE_DEPENDENT |
| candidate_fingerprint | Server | Server / implicit | Server | text | YES | NO | NO | YES (default/server) | NO | Server-owned metadata; MATCH |
| observation_window | Absent / not required | Absent | Model supplied at Save | jsonb | YES | SQL allows empty; authenticated source must be bound | NO | NO | NO | TYPE_MISMATCH: {from,to} timezone ISO; from<=to<=cutoff |
| pattern_classification | Absent / not required | Absent | Model supplied at Save | text ONE_EVENT/REPEATED_PATTERN/ROBUST_OPERATIONAL_RELATIONSHIP | YES | NO | NO | NO | NO | MISSING_CONTRACT |
| supporting_evidence_refs | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | jsonb | YES | YES | NO | YES (default/server) | NO | PROVENANCE_DEPENDENT: canonical type, same property, existing classification UUID, unique within/across relations; total refs >=1 |
| contradicting_evidence_refs | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | jsonb | YES | YES | NO | YES (default/server) | NO | PROVENANCE_DEPENDENT: canonical type, same property, existing classification UUID, unique within/across relations; total refs >=1 |
| ambiguous_evidence_refs | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | jsonb | YES | YES | NO | YES (default/server) | NO | PROVENANCE_DEPENDENT: canonical type, same property, existing classification UUID, unique within/across relations; total refs >=1 |
| missing_evidence | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | jsonb | YES | YES | NO | YES (default/server) | NO | INVALID_EMPTY_STATE: D1 [] allowed; D2 adapter nonempty; explicit semantic review required before SAVE_READY |
| alternative_explanations | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | jsonb | YES | YES | NO | YES (default/server) | NO | INVALID_EMPTY_STATE: D1 [] allowed; D2 adapter nonempty; explicit semantic review required before SAVE_READY |
| counterexample_review | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | text | YES | NO | NO | NO | NO | PROVENANCE_DEPENDENT |
| confounders | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | jsonb | YES | YES | NO | YES (default/server) | NO | INVALID_EMPTY_STATE: D1 [] allowed; D2 adapter nonempty; explicit semantic review required before SAVE_READY |
| missing_variables | Absent / not required | Absent | Model supplied at Save | jsonb | YES | YES | NO | YES (default/server) | NO | INVALID_EMPTY_STATE: D1 [] allowed; D2 adapter nonempty; explicit semantic review required before SAVE_READY |
| selection_bias_review | Absent / not required | Absent | Model supplied at Save | text | YES | NO | NO | NO | NO | MISSING_CONTRACT |
| survivorship_bias_review | Absent / not required | Absent | Model supplied at Save | text | YES | NO | NO | NO | NO | MISSING_CONTRACT |
| temporal_stability_review | Absent / not required | Absent | Model supplied at Save | text | YES | NO | NO | NO | NO | MISSING_CONTRACT |
| source_completeness_review | Absent / not required | Absent | Model supplied at Save | text | YES | NO | NO | NO | NO | MISSING_CONTRACT |
| causal_state | Reasoning/context projection | Present (partial for reviews) | Model may regenerate | text NON_CAUSAL/NOT_ESTABLISHED | YES | NO | NO | NO | NO | PROVENANCE_DEPENDENT |
| proposal_reason | Absent / not required | Absent | Model supplied at Save | text | YES | NO | NO | NO | NO | MISSING_CONTRACT |
| proposer_type | Server | Server / implicit | Server | text HUMAN/ATLAS_ANALYSIS | YES | NO | NO | YES (default/server) | NO | Server-owned metadata; MATCH |
| proposer_actor_id | Server | Server / implicit | Server | text | NO / conditional | blank → null | YES | YES (default/server) | NO | Server-owned metadata; MATCH |
| atlas_analysis | Absent / not required | Absent | Model supplied at Save | text | NO / conditional | blank → null | YES | YES (default/server) | NO | MISSING_CONTRACT |
| atlas_critique | Absent / not required | Absent | Model supplied at Save | text | NO / conditional | blank → null | YES | YES (default/server) | NO | MISSING_CONTRACT |
| review_state | Server | Server / implicit | Server | text DETECTED/PROPOSED at creation; review transitions governed by D1 | YES | NO | NO | YES (default/server) | NO | Server-owned metadata; MATCH; transitions and authority unchanged |
| reviewer_actor_id | Server | Server / implicit | Server | text | NO / conditional | blank → null | YES | YES (default/server) | NO | Server-owned metadata; MATCH; all-null at creation, complete decision tuple on review |
| reviewer_actor_name | Server | Server / implicit | Server | text | NO / conditional | blank → null | YES | YES (default/server) | NO | Server-owned metadata; MATCH; all-null at creation, complete decision tuple on review |
| reviewer_actor_role | Server | Server / implicit | Server | text | NO / conditional | blank → null | YES | YES (default/server) | NO | Server-owned metadata; MATCH; all-null at creation, complete decision tuple on review |
| review_decision_reason | Server | Server / implicit | Server | text | NO / conditional | blank → null | YES | YES (default/server) | NO | Server-owned metadata; MATCH; all-null at creation, complete decision tuple on review |
| reviewed_at | Server | Server / implicit | Server | timestamptz | NO / conditional | NO | YES | YES (default/server) | NO | Server-owned metadata; MATCH; all-null at creation, complete decision tuple on review |
| resulting_draft_version_id | Server | Server / implicit | Server | uuid | NO / conditional | NO | YES | YES (default/server) | NO | Server-owned metadata; MATCH; null in D2, D3 absent; SQL UUID syntax/FK |
| created_by | Server | Server / implicit | Server | text | YES | SQL allows empty; authenticated source must be bound | NO | YES (default/server) | NO | Server-owned metadata; MATCH |
| created_by_name | Server | Server / implicit | Server | text | YES | SQL allows empty; authenticated source must be bound | NO | YES (default/server) | NO | Server-owned metadata; MATCH |
| created_by_role | Server | Server / implicit | Server | text | YES | SQL allows empty; authenticated source must be bound | NO | YES (default/server) | NO | Server-owned metadata; MATCH |
| created_at | Server | Server / implicit | Server | timestamptz | YES | NO | NO | YES (default/server) | NO | Server-owned metadata; MATCH |
| updated_at | Server | Server / implicit | Server | timestamptz | YES | NO | NO | YES (default/server) | NO | Server-owned metadata; MATCH |

## Non-column contracts

Required findings are validated governed reasoning/provenance, not candidate columns. Preserve all fulfilled obligation IDs in package metadata and include validated finding statements in critique. Property, exact target/version, cutoff/fingerprint, canonical relation sets, creator ID/name/role and selected action bind the frozen payload. Confidence/status are proposals only. No learning candidate changes Physics, replay, applicability, confidence or operations.

## Explicit review contract and implementation decision

Contained application-only fix: ten review domains (missing evidence, alternatives, confounders, missing variables, counterexamples, selection bias, survivorship bias, temporal stability, source completeness, independence). FINDINGS references validated claims/findings; UNKNOWN references explicit uncertainty; NONE_FOUND is explicit and scoped to the bounded reviewed input; NOT_EVALUATED blocks SAVE_READY. Empty arrays alone, null, omitted, blank and malformed reviews cannot certify readiness. No model is called during normalization. Legacy packages remain ANALYSIS_ACTIVE and cannot be saved.

Normalize once, run the exact adapter builder plus shared D1 domain/store target/reference validation, freeze full normalized candidate input and proposal payload, and mark SAVE_READY only on success. Explicit Save uses that payload, rechecks authority/freshness and final D1 validation, inserts once, and consumes the package without a provider call. No schema or D1 business-rule change. All five actions receive dry-run coverage; existing-target eligibility continues to exclude NEW.
