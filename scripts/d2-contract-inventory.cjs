const fs=require('node:fs');
const sql=fs.readFileSync('database/migrations/0019_house_physics_learning_candidates.sql','utf8').split('create table if not exists public.houseos_physics_learning_candidate_events')[0];
const fields=[...sql.matchAll(/^  ([a-z_]+) (uuid|text|jsonb|timestamptz)([^\n]*)/gm)];
const frozen=new Set('property_id proposed_action target_proposition_id target_version_id source_cutoff source_fingerprint supporting_evidence_refs contradicting_evidence_refs ambiguous_evidence_refs missing_evidence alternative_explanations counterexample_review confounders causal_state proposer_actor_id created_by_role'.split(' '));
const server=new Set('id candidate_fingerprint proposer_type proposer_actor_id review_state reviewer_actor_id reviewer_actor_name reviewer_actor_role review_decision_reason reviewed_at resulting_draft_version_id created_by created_by_name created_by_role created_at updated_at'.split(' '));
const lists=new Set('supporting_evidence_refs contradicting_evidence_refs ambiguous_evidence_refs missing_evidence alternative_explanations confounders missing_variables'.split(' '));
const requiredText=new Set('property_id source_fingerprint candidate_fingerprint counterexample_review selection_bias_review survivorship_bias_review temporal_stability_review source_completeness_review proposal_reason'.split(' '));
const enums={proposed_action:'NEW/REVISE/CHALLENGE/RETIRE/NO_CHANGE',proposed_confidence:'UNESTABLISHED/EMERGING/SUPPORTED/STRONG',proposed_status:'PROPOSED/TESTING/SUPPORTED/CONTESTED/RETIRED',pattern_classification:'ONE_EVENT/REPEATED_PATTERN/ROBUST_OPERATIONAL_RELATIONSHIP',causal_state:'NON_CAUSAL/NOT_ESTABLISHED',proposer_type:'HUMAN/ATLAS_ANALYSIS',review_state:'DETECTED/PROPOSED at creation; review transitions governed by D1'};
const gaps=[
'Confounders: [] accepted by analysis/frozen parser, rejected by Atlas adapter; required findings were omitted from uncertain-claim extraction.',
'Missing evidence: [] accepted by frozen parser, rejected by adapter.',
'Alternatives: [] accepted by frozen parser, rejected by adapter.',
'Missing variables: absent from frozen package, required nonempty by adapter.',
'Counterexamples: boilerplate substitutes for an explicit evaluated review.',
'Selection bias: generic bias string does not establish this required review.',
'Survivorship bias: generic bias string does not establish this required review.',
'Temporal stability: absent from frozen package.',
'Source completeness: absent from frozen package.',
'Independence: policy boilerplate does not prove an evaluated review.',
'Proposed statement: absent; required for NEW/REVISE/CHALLENGE and invented during Save.',
'Proposed conditions: absent; model may replace bounded conditions during Save.',
'Proposed confidence: absent; nullable enum may be invented during Save.',
'Proposed status: absent; nullable enum may be invented during Save.',
'Observation window: absent; required ordered timestamps at/before cutoff.',
'Pattern class: absent; repetition must not silently become independence.',
'Proposal reason: absent; required nonblank.',
'Atlas analysis/critique and contradiction/ambiguity reviews: not frozen as complete persistence metadata.',
'Actor display name/creator metadata: only ID/role frozen; full creator identity not bound.',
'Payload types/empty/null/omission: adapter filters malformed lists and coerces object shapes; domain types do not enforce SQL enums/UUIDs.',
'Readiness and integrity: ACTIVE does not imply a D1-valid complete payload; no pre-Save shared dry validation or sealed payload.'
];
let out=`# D2 SAVE_READY contract audit\n\nBase: 8bd4c8c5addadd9873036dd11b66696f7bddd570. Read-only local source audit; no Preview or Production access.\n\n${fields.length} persisted candidate fields; ${gaps.length} distinct cross-layer gaps (grouped by contract surface, not counted per occurrence).\n\n## Authoritative sources\n\nD1 domain createPhysicsLearningCandidate; store createLearningCandidate/target/reference validation; API enum parsing; applied migrations 0019, 0020, 0021. Applied migrations remain immutable. The exact hosted rejection belongs to the Atlas proposal adapter, not the SQL trigger: D1 permits empty review arrays.\n\n## Complete mismatch inventory (before implementation)\n\n${gaps.map((g,i)=>`${i+1}. ${g}`).join('\n')}\n\n## Field matrix\n\nA = validated analysis; B = legacy frozen package; C = legacy proposal payload; D = authoritative persisted contract. “Server” means generated/authenticated, never model supplied. Omission is an input rule; stored columns always exist. Nullable optional text normalizes blank to null. No D1 field requires an explicit none-found result; the D2 adapter additionally requires nonempty review arrays.\n\n| Field | A | B | C | D: type/state | Persisted required | Empty | Null | Input omission | Explicit none-found required by D1 | Rule / classification |\n|---|---|---|---|---|---|---|---|---|---|---|\n`;
for(const [,name,type,tail] of fields){
 const nullable=!tail.includes('not null')&&name!=='id';
 const optional=nullable||server.has(name)||lists.has(name)||name==='proposed_conditions';
 let rule=server.has(name)?'Server-owned metadata; MATCH':frozen.has(name)?'PROVENANCE_DEPENDENT':'MISSING_CONTRACT';
 if(name.startsWith('target_'))rule='ACTION_DEPENDENT: NEW forbids both; all other actions require both, exact same-property version/proposition';
 if(name==='proposed_statement')rule='ACTION_DEPENDENT: NEW/REVISE/CHALLENGE require nonblank; RETIRE/NO_CHANGE nullable';
 if(name.endsWith('_refs'))rule='PROVENANCE_DEPENDENT: canonical type, same property, existing classification UUID, unique within/across relations; total refs >=1';
 if(name==='observation_window')rule='TYPE_MISMATCH: {from,to} timezone ISO; from<=to<=cutoff';
 if(['missing_evidence','alternative_explanations','confounders','missing_variables'].includes(name))rule='INVALID_EMPTY_STATE: D1 [] allowed; D2 adapter nonempty; explicit semantic review required before SAVE_READY';
 if(name==='review_state')rule+='; transitions and authority unchanged';
 if(name.startsWith('reviewer_')||name==='review_decision_reason'||name==='reviewed_at')rule+='; all-null at creation, complete decision tuple on review';
 if(name==='resulting_draft_version_id')rule+='; null in D2, D3 absent';
 if(type==='uuid')rule+='; SQL UUID syntax/FK';
 const a=server.has(name)?'Server':frozen.has(name)?'Reasoning/context projection':'Absent / not required';
 const b=server.has(name)?'Server / implicit':frozen.has(name)?'Present (partial for reviews)':'Absent';
 const c=server.has(name)?'Server':frozen.has(name)?'Model may regenerate':'Model supplied at Save';
 const empty=lists.has(name)||name==='proposed_conditions'?'YES':requiredText.has(name)||enums[name]||type==='timestamptz'||type==='uuid'?'NO':nullable?'blank → null':'SQL allows empty; authenticated source must be bound';
 out+=`| ${name} | ${a} | ${b} | ${c} | ${type}${enums[name]?' '+enums[name]:''} | ${nullable?'NO / conditional':'YES'} | ${empty} | ${nullable?'YES':'NO'} | ${optional?'YES (default/server)':'NO'} | NO | ${rule} |\n`;
}
out+='\n## Non-column contracts\n\nRequired findings are validated governed reasoning/provenance, not candidate columns. Preserve all fulfilled obligation IDs in package metadata and include validated finding statements in critique. Property, exact target/version, cutoff/fingerprint, canonical relation sets, creator ID/name/role and selected action bind the frozen payload. Confidence/status are proposals only. No learning candidate changes Physics, replay, applicability, confidence or operations.\n\n## Explicit review contract and implementation decision\n\nContained application-only fix: ten review domains (missing evidence, alternatives, confounders, missing variables, counterexamples, selection bias, survivorship bias, temporal stability, source completeness, independence). FINDINGS references validated claims/findings; UNKNOWN references explicit uncertainty; NONE_FOUND is explicit and scoped to the bounded reviewed input; NOT_EVALUATED blocks SAVE_READY. Empty arrays alone, null, omitted, blank and malformed reviews cannot certify readiness. No model is called during normalization. Legacy packages remain ANALYSIS_ACTIVE and cannot be saved.\n\nNormalize once, run the exact adapter builder plus shared D1 domain/store target/reference validation, freeze full normalized candidate input and proposal payload, and mark SAVE_READY only on success. Explicit Save uses that payload, rechecks authority/freshness and final D1 validation, inserts once, and consumes the package without a provider call. No schema or D1 business-rule change. All five actions receive dry-run coverage; existing-target eligibility continues to exclude NEW.\n';
fs.mkdirSync('docs/acceptance',{recursive:true});fs.writeFileSync('docs/acceptance/d2-save-ready-contract-audit.md',out);
console.log(JSON.stringify({fields:fields.length,gaps:gaps.length}));
