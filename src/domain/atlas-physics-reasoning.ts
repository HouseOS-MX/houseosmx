import type {PhysicsEvidenceClassification,PhysicsPropositionVersion,PhysicsRegistryEntry} from "@/domain/house-physics";

export type AtlasPhysicsMode="CURRENT"|"REPLAY";
export type AtlasReasoningClaimKind="FACT"|"GOVERNED_PHYSICS"|"INFERENCE"|"UNCERTAINTY"|"MISSING_INFORMATION"|"RECOMMENDATION";
export type AtlasClaimEpistemicStatus="ESTABLISHED"|"BOUNDED_INFERENCE"|"UNKNOWN"|"AMBIGUOUS"|"NOT_ESTABLISHED"|"HISTORICAL";
export type AtlasReasoningClaim={kind:AtlasReasoningClaimKind;epistemicStatus:AtlasClaimEpistemicStatus;statement:string;supportingClaimIds:string[]};
export type AtlasCausalityClassification="NON_CAUSAL"|"NOT_ESTABLISHED"|"ESTABLISHED";
export type AtlasGovernedReasoning={summary:string;claims:AtlasReasoningClaim[];limitations:string[];causality:AtlasCausalityClassification;actionExecuted:false;operationalMutation:false;causalConclusion:false};
export type AtlasBoundedClaim={id:string;kind:"SCOPE"|"PROPOSITION"|"EVIDENCE"|"TOOL_RESULT";data:unknown};
export type AtlasDisclosureObligations={contradictingClaimIds:string[];ambiguousClaimIds:string[]};
export type AtlasEvidenceProvenanceState="ACTIVE"|"CORRECTED"|"SUPERSEDED";
export type AtlasMaterialConclusionClassification="SUPPORTED"|"BOUNDED_INFERENCE"|"BOUNDED_WITH_UNCERTAINTY"|"CONTESTED";

export type AtlasReasoningProvenance={
  schemaVersion:1;
  reasoningMode:"GOVERNED_PHYSICS";
  turnMode:AtlasPhysicsMode;
  replayScopeId:string;
  effectiveCutoff:string;
  selectedPropositionIds:string[];
  selectedVersionIds:string[];
  evidenceClassifications:Array<{
    classificationId:string;
    propositionId:string;
    propositionVersion:number;
    relation:PhysicsEvidenceClassification["relation"];
    state:AtlasEvidenceProvenanceState;
    usableAsCurrentFact:boolean;
    supersedesClassificationId:string|null;
  }>;
  materialConclusionClassification:AtlasMaterialConclusionClassification;
  supportingBoundedClaimIds:string[];
  uncertaintyClassification:"NONE"|"NOT_ESTABLISHED";
  causality:AtlasCausalityClassification;
  unsupportedCausality:"NOT_ESTABLISHED";
  actionExecuted:false;
  operationalMutation:false;
  physicsMutation:false;
  learningMutation:false;
};

export type AtlasPhysicsEvidenceView={
  classification:PhysicsEvidenceClassification;
  active:boolean;
  provenanceState:AtlasEvidenceProvenanceState;
  usableAsCurrentFact:boolean;
  claimId:string;
};

export type AtlasPhysicsPropositionView={
  propositionId:string;
  propositionKey:string;
  selectedVersion:PhysicsPropositionVersion;
  publishedVersions:PhysicsPropositionVersion[];
  evidenceHistory:AtlasPhysicsEvidenceView[];
  claimId:string;
};

export type AtlasPhysicsProjection={
  mode:AtlasPhysicsMode;
  asOf:string;
  replayCutoff:string|null;
  propositions:AtlasPhysicsPropositionView[];
  claims:AtlasBoundedClaim[];
  draftsExcluded:true;
  causalConclusion:false;
};

const isoWithZone=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const canonicalSupportId=/^(?:physics:[^\s:]+:v\d+|physics-evidence:[^\s:]+)$/;
const clean=(value:unknown)=>typeof value==="string"?value.trim():"";
const time=(value:string|null|undefined)=>value?Date.parse(value):Number.NaN;

export function parseReplayCutoff(value:unknown){
  const text=clean(value);
  if(!isoWithZone.test(text)||!Number.isFinite(Date.parse(text)))throw new Error("Replay requires an explicit valid ISO 8601 timestamp with a timezone.");
  return new Date(text).toISOString();
}

export function detectAtlasReplayRequest(message:string){
  const replayIntent=/\b(?:as[ -]of|replay|at that time|what (?:did|would) (?:we|atlas) know|historical view)\b/i.test(message);
  if(!replayIntent)return{mode:"CURRENT" as const,cutoff:null};
  const timestamp=message.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})/)?.[0];
  return{mode:"REPLAY" as const,cutoff:parseReplayCutoff(timestamp)};
}

function evidenceAt(classifications:PhysicsEvidenceClassification[],cutoffMs:number){
  const available=classifications.filter(item=>time(item.classifiedAt)<=cutoffMs).sort((a,b)=>time(a.classifiedAt)-time(b.classifiedAt));
  const superseded=new Set(available.map(item=>item.supersedesClassificationId).filter((id):id is string=>Boolean(id)));
  return available.map(classification=>{
    const active=!superseded.has(classification.id);
    const provenanceState:AtlasEvidenceProvenanceState=!active?"SUPERSEDED":classification.supersedesClassificationId?"CORRECTED":"ACTIVE";
    const concrete=classification.sourceTruth.kind!=="UNKNOWN"&&classification.sourceTruth.kind!=="MISSING";
    const usableAsCurrentFact=active&&concrete&&(classification.relation==="SUPPORTS"||classification.relation==="CONTRADICTS");
    return{classification,active,provenanceState,usableAsCurrentFact,claimId:`physics-evidence:${classification.id}`};
  });
}

export function projectAtlasPhysicsRegistry(entries:PhysicsRegistryEntry[],options:{mode:AtlasPhysicsMode;cutoff?:string|null;now?:string;query?:string}):AtlasPhysicsProjection{
  const cutoff=options.mode==="REPLAY"?parseReplayCutoff(options.cutoff):null;
  const asOf=cutoff||(options.now?new Date(options.now).toISOString():new Date().toISOString());
  const cutoffMs=Date.parse(asOf);
  const query=clean(options.query).toLowerCase();
  const propositions:AtlasPhysicsPropositionView[]=[];
  for(const entry of entries){
    const published=entry.versions
      .filter(version=>version.governanceState==="PUBLISHED"&&Boolean(version.publishedAt)&&time(version.publishedAt)<=cutoffMs)
      .sort((a,b)=>a.version-b.version);
    const selectedVersion=published.at(-1);
    if(!selectedVersion)continue;
    if(query&&!`${entry.propositionId} ${entry.propositionKey} ${selectedVersion.domain} ${selectedVersion.title} ${selectedVersion.statement}`.toLowerCase().includes(query))continue;
    const evidenceHistory=evidenceAt(entry.classifications.filter(item=>published.some(version=>version.version===item.propositionVersion)),cutoffMs);
    propositions.push({propositionId:entry.propositionId,propositionKey:entry.propositionKey,selectedVersion,publishedVersions:published,evidenceHistory,claimId:`physics:${entry.propositionId}:v${selectedVersion.version}`});
  }
  propositions.sort((a,b)=>a.selectedVersion.title.localeCompare(b.selectedVersion.title));
  const scope:AtlasBoundedClaim={id:`physics-scope:${options.mode.toLowerCase()}:${asOf}`,kind:"SCOPE",data:{mode:options.mode,asOf,replayCutoff:cutoff,draftsExcluded:true}};
  const claims:AtlasBoundedClaim[]=[scope];
  for(const proposition of propositions){
    claims.push({id:proposition.claimId,kind:"PROPOSITION",data:proposition.selectedVersion});
    for(const evidence of proposition.evidenceHistory)claims.push({id:evidence.claimId,kind:"EVIDENCE",data:{...evidence.classification,active:evidence.active,provenanceState:evidence.provenanceState,usableAsCurrentFact:evidence.usableAsCurrentFact}});
  }
  return{mode:options.mode,asOf,replayCutoff:cutoff,propositions,claims,draftsExcluded:true,causalConclusion:false};
}

function numbers(value:string){return value.match(/-?\d+(?:[.,]\d+)*/g)?.map(item=>item.replace(/,/g,""))||[]}
function sourceText(value:unknown){return JSON.stringify(value).toLowerCase()}
function record(value:unknown){return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null}
function stringValue(value:unknown){return typeof value==="string"?value:""}
function numberValue(value:unknown){return typeof value==="number"&&Number.isFinite(value)?value:0}

export function deriveAtlasDisclosureObligations(boundedClaims:AtlasBoundedClaim[]):AtlasDisclosureObligations{
  const relevant=boundedClaims.filter(claim=>{
    if(claim.kind!=="EVIDENCE")return false;
    const data=record(claim.data);
    return Boolean(data)&&data!.active!==false&&data!.provenanceState!=="SUPERSEDED";
  });
  const ids=(relation:"CONTRADICTS"|"AMBIGUOUS")=>[...new Set(relevant.filter(claim=>record(claim.data)?.relation===relation).map(claim=>claim.id))].sort();
  return{contradictingClaimIds:ids("CONTRADICTS"),ambiguousClaimIds:ids("AMBIGUOUS")};
}

function validatesDisclosure(claim:AtlasReasoningClaim,id:string,relation:"CONTRADICTS"|"AMBIGUOUS"){
  if(!claim.supportingClaimIds.includes(id))return false;
  if(relation==="CONTRADICTS")return /contradict|conflict|counterexample|weakens|argues against|contested/i.test(claim.statement);
  return(claim.kind==="UNCERTAINTY"||claim.kind==="MISSING_INFORMATION")&&/ambiguous|uncertain|mixed|unsettled|not established|unknown/i.test(claim.statement);
}

export function validateAtlasGovernedReasoning(value:unknown,boundedClaims:AtlasBoundedClaim[]):AtlasGovernedReasoning{
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Atlas governed reasoning is not an object.");
  const input=value as Record<string,unknown>;
  const summary=clean(input.summary),limitations=Array.isArray(input.limitations)?input.limitations.map(clean).filter(Boolean):[];
  const causality=clean(input.causality) as AtlasCausalityClassification;
  if(!summary)throw new Error("Atlas governed reasoning requires a summary.");
  if(!new Set<AtlasCausalityClassification>(["NON_CAUSAL","NOT_ESTABLISHED","ESTABLISHED"]).has(causality))throw new Error("Atlas governed reasoning requires a valid causality classification.");
  if(input.actionExecuted!==false||input.operationalMutation!==false||input.causalConclusion!==false)throw new Error("Atlas governed reasoning crossed a read-only or causal boundary.");
  if(!Array.isArray(input.claims)||!input.claims.length)throw new Error("Atlas governed reasoning requires bounded claims.");
  const available=new Map(boundedClaims.map(claim=>[claim.id,claim]));
  const kinds=new Set<AtlasReasoningClaimKind>(["FACT","GOVERNED_PHYSICS","INFERENCE","UNCERTAINTY","MISSING_INFORMATION","RECOMMENDATION"]);
  const epistemicStatuses=new Set<AtlasClaimEpistemicStatus>(["ESTABLISHED","BOUNDED_INFERENCE","UNKNOWN","AMBIGUOUS","NOT_ESTABLISHED","HISTORICAL"]);
  let establishedCausalClaim=false,explicitlyUnestablishedCausalClaim=false;
  const claims=input.claims.map((raw,index)=>{
    if(!raw||typeof raw!=="object"||Array.isArray(raw))throw new Error(`Atlas claim ${index+1} is invalid.`);
    const row=raw as Record<string,unknown>,kind=clean(row.kind) as AtlasReasoningClaimKind,epistemicStatus=clean(row.epistemicStatus) as AtlasClaimEpistemicStatus,statement=clean(row.statement);
    if(!kinds.has(kind)||!epistemicStatuses.has(epistemicStatus)||!statement)throw new Error(`Atlas claim ${index+1} is invalid.`);
    if((kind==="FACT"||kind==="GOVERNED_PHYSICS")&&!new Set<AtlasClaimEpistemicStatus>(["ESTABLISHED","HISTORICAL"]).has(epistemicStatus))throw new Error(`Atlas claim ${index+1} has an invalid epistemic status for ${kind}.`);
    if((kind==="INFERENCE"||kind==="RECOMMENDATION")&&epistemicStatus!=="BOUNDED_INFERENCE")throw new Error(`Atlas claim ${index+1} has an invalid epistemic status for ${kind}.`);
    if((kind==="UNCERTAINTY"||kind==="MISSING_INFORMATION")&&!new Set<AtlasClaimEpistemicStatus>(["UNKNOWN","AMBIGUOUS","NOT_ESTABLISHED","HISTORICAL"]).has(epistemicStatus))throw new Error(`Atlas claim ${index+1} has an invalid epistemic status for ${kind}.`);
    const supportingClaimIds=Array.isArray(row.supportingClaimIds)?row.supportingClaimIds.map(clean).filter(Boolean):[];
    if(!supportingClaimIds.length)throw new Error(`Atlas claim ${index+1} has no bounded support.`);
    const sources=supportingClaimIds.map(id=>{if(!canonicalSupportId.test(id))throw new Error(`Atlas claim ${index+1} cites a non-canonical support claim ID.`);const claim=available.get(id);if(!claim)throw new Error(`Atlas claim ${index+1} cites unknown claim ID ${id}.`);if(claim.kind==="TOOL_RESULT")throw new Error(`Atlas claim ${index+1} cites a non-canonical tool-call claim ID.`);return claim});
    const combined=sources.map(source=>sourceText(source.data)).join(" ");
    for(const number of numbers(statement))if(!combined.includes(number.toLowerCase()))throw new Error(`Atlas claim ${index+1} contains an unsupported number (${number}).`);
    const evidenceSources=sources.filter(source=>source.kind==="EVIDENCE").map(source=>record(source.data)).filter((source):source is Record<string,unknown>=>Boolean(source));
    const unknown=evidenceSources.some(source=>/\"kind\":\"(?:unknown|missing)\"/.test(sourceText(source)));
    const superseded=evidenceSources.some(source=>source.active===false||source.provenanceState==="SUPERSEDED");
    const unusable=evidenceSources.some(source=>source.usableAsCurrentFact===false||source.active===false||/\"kind\":\"(?:unknown|missing)\"/.test(sourceText(source))||source.relation==="AMBIGUOUS"||source.relation==="NOT_APPLICABLE");
    const historical=epistemicStatus==="HISTORICAL"&&/historical|previously|formerly|at that time|as of/i.test(statement)&&superseded&&!unknown;
    const currentMaterial=kind==="FACT"||kind==="INFERENCE"||kind==="RECOMMENDATION"||kind==="GOVERNED_PHYSICS";
    if(unknown&&currentMaterial)throw new Error(`Atlas claim ${index+1} converts unknown evidence into fact.`);
    if(superseded&&currentMaterial&&!historical)throw new Error(`Atlas claim ${index+1} promotes superseded evidence to current fact.`);
    if(unusable&&currentMaterial&&!historical)throw new Error(`Atlas claim ${index+1} uses evidence that is not usable as a current fact.`);
    const causalLanguage=/\b(?:caused|causes|because of|led to|resulted in)\b/i.test(statement);
    const explicitlyNotEstablished=(kind==="UNCERTAINTY"||kind==="MISSING_INFORMATION")&&/not established|not supported|unknown|cannot be established/i.test(statement);
    const causalSupport=sources.some(source=>/causal[_a-z]*\":true/.test(sourceText(source.data)));
    if(causalLanguage&&!explicitlyNotEstablished&&!causalSupport)throw new Error(`Atlas claim ${index+1} asserts unsupported causality.`);
    if(causalLanguage&&explicitlyNotEstablished)explicitlyUnestablishedCausalClaim=true;
    if(causalLanguage&&!explicitlyNotEstablished&&causalSupport)establishedCausalClaim=true;
    const conflict=sources.some(source=>/\"relation\":\"(?:contradicts|ambiguous)\"/.test(sourceText(source.data)));
    if(conflict&&(kind==="FACT"||kind==="GOVERNED_PHYSICS")&&!/contradict|ambiguous|mixed|uncertain|contested/i.test(statement))throw new Error(`Atlas claim ${index+1} hides conflicting evidence.`);
    return{kind,epistemicStatus,statement,supportingClaimIds};
  });
  const obligations=deriveAtlasDisclosureObligations(boundedClaims);
  for(const id of obligations.contradictingClaimIds)if(!claims.some(claim=>validatesDisclosure(claim,id,"CONTRADICTS")))throw new Error(`Atlas reasoning fails required CONTRADICTS disclosure for ${id}.`);
  for(const id of obligations.ambiguousClaimIds)if(!claims.some(claim=>validatesDisclosure(claim,id,"AMBIGUOUS")))throw new Error(`Atlas reasoning fails required AMBIGUOUS disclosure for ${id}.`);
  if(causality==="NOT_ESTABLISHED"&&!explicitlyUnestablishedCausalClaim)throw new Error("Atlas causality NOT_ESTABLISHED requires an explicit causal uncertainty claim.");
  if(causality==="ESTABLISHED"&&!establishedCausalClaim)throw new Error("Atlas causality ESTABLISHED requires governed causal evidence.");
  if(causality==="NON_CAUSAL"&&(explicitlyUnestablishedCausalClaim||establishedCausalClaim))throw new Error("Atlas causal reasoning requires an explicit causality classification.");
  if(/\b(?:caused|causes|because of|led to|resulted in)\b/i.test(summary)&&!/not established|not supported|unknown|cannot be established/i.test(summary)&&causality!=="ESTABLISHED")throw new Error("Atlas summary asserts unsupported causality.");
  return{summary,claims,limitations,causality,actionExecuted:false,operationalMutation:false,causalConclusion:false};
}

export function buildAtlasReasoningProvenance(reasoning:AtlasGovernedReasoning,boundedClaims:AtlasBoundedClaim[]):AtlasReasoningProvenance{
  const scope=boundedClaims.find(claim=>claim.kind==="SCOPE");
  const scopeData=record(scope?.data);
  const turnMode=scopeData?.mode==="REPLAY"?"REPLAY":"CURRENT";
  const effectiveCutoff=stringValue(scopeData?.asOf);
  if(!scope||!effectiveCutoff)throw new Error("Atlas Physics reasoning is missing its bounded replay scope.");

  const supportingBoundedClaimIds=[...new Set(reasoning.claims.flatMap(claim=>claim.supportingClaimIds))].sort();
  const supportingIds=new Set(supportingBoundedClaimIds);
  const propositionClaims=boundedClaims.filter(claim=>claim.kind==="PROPOSITION").map(claim=>({claim,data:record(claim.data)})).filter((item):item is {claim:AtlasBoundedClaim;data:Record<string,unknown>}=>Boolean(item.data));
  const evidenceClaims=boundedClaims.filter(claim=>claim.kind==="EVIDENCE").map(claim=>({claim,data:record(claim.data)})).filter((item):item is {claim:AtlasBoundedClaim;data:Record<string,unknown>}=>Boolean(item.data));
  const selectedPropositionIds=new Set<string>();
  for(const item of propositionClaims)if(supportingIds.has(item.claim.id))selectedPropositionIds.add(stringValue(item.data.propositionId));
  for(const item of evidenceClaims)if(supportingIds.has(item.claim.id))selectedPropositionIds.add(stringValue(item.data.propositionId));
  const propositions=propositionClaims.filter(item=>selectedPropositionIds.has(stringValue(item.data.propositionId))).map(item=>item.data);
  const evidence=evidenceClaims.filter(item=>selectedPropositionIds.has(stringValue(item.data.propositionId))).map(item=>item.data);
  const evidenceClassifications=evidence.map(item=>{
    const active=item.active===true;
    const supersedesClassificationId=stringValue(item.supersedesClassificationId)||null;
    const state=(stringValue(item.provenanceState)||(!active?"SUPERSEDED":supersedesClassificationId?"CORRECTED":"ACTIVE")) as AtlasEvidenceProvenanceState;
    return{
      classificationId:stringValue(item.id),
      propositionId:stringValue(item.propositionId),
      propositionVersion:numberValue(item.propositionVersion),
      relation:stringValue(item.relation) as PhysicsEvidenceClassification["relation"],
      state,
      usableAsCurrentFact:item.usableAsCurrentFact===true,
      supersedesClassificationId,
    };
  }).filter(item=>item.classificationId).sort((a,b)=>a.classificationId.localeCompare(b.classificationId));
  const hasContestedActiveEvidence=evidenceClassifications.some(item=>item.state!=="SUPERSEDED"&&(item.relation==="AMBIGUOUS"||item.relation==="CONTRADICTS"));
  const hasUncertainty=reasoning.claims.some(claim=>claim.kind==="UNCERTAINTY"||claim.kind==="MISSING_INFORMATION");
  const hasInference=reasoning.claims.some(claim=>claim.kind==="INFERENCE");
  const materialConclusionClassification:AtlasMaterialConclusionClassification=hasContestedActiveEvidence?"CONTESTED":hasUncertainty?"BOUNDED_WITH_UNCERTAINTY":hasInference?"BOUNDED_INFERENCE":"SUPPORTED";

  return{
    schemaVersion:1,
    reasoningMode:"GOVERNED_PHYSICS",
    turnMode,
    replayScopeId:scope.id,
    effectiveCutoff,
    selectedPropositionIds:[...selectedPropositionIds].filter(Boolean).sort(),
    selectedVersionIds:[...new Set(propositions.map(item=>stringValue(item.id)).filter(Boolean))].sort(),
    evidenceClassifications,
    materialConclusionClassification,
    supportingBoundedClaimIds,
    uncertaintyClassification:hasUncertainty?"NOT_ESTABLISHED":"NONE",
    causality:reasoning.causality,
    unsupportedCausality:"NOT_ESTABLISHED",
    actionExecuted:false,
    operationalMutation:false,
    physicsMutation:false,
    learningMutation:false,
  };
}

export function compareAtlasReasoningProvenance(left:AtlasReasoningProvenance,right:AtlasReasoningProvenance){
  const material=(value:AtlasReasoningProvenance)=>({
    schemaVersion:value.schemaVersion,
    reasoningMode:value.reasoningMode,
    turnMode:value.turnMode,
    replayScopeId:value.replayScopeId,
    effectiveCutoff:value.effectiveCutoff,
    selectedPropositionIds:value.selectedPropositionIds,
    selectedVersionIds:value.selectedVersionIds,
    evidenceClassifications:value.evidenceClassifications,
    materialConclusionClassification:value.materialConclusionClassification,
    supportingBoundedClaimIds:value.supportingBoundedClaimIds,
    uncertaintyClassification:value.uncertaintyClassification,
    causality:value.causality,
    unsupportedCausality:value.unsupportedCausality,
    actionExecuted:value.actionExecuted,
    operationalMutation:value.operationalMutation,
    physicsMutation:value.physicsMutation,
    learningMutation:value.learningMutation,
  });
  return JSON.stringify(material(left))===JSON.stringify(material(right));
}

export function renderAtlasGovernedReasoning(reasoning:AtlasGovernedReasoning,provenance?:AtlasReasoningProvenance){
  const groups:Array<[string,AtlasReasoningClaimKind[]]>=[
    ["FACTS",["FACT"]],
    ["HOUSE PHYSICS",["GOVERNED_PHYSICS"]],
    ["INFERENCE",["INFERENCE","RECOMMENDATION"]],
    ["UNKNOWN / NOT ESTABLISHED",["UNCERTAINTY","MISSING_INFORMATION"]],
  ];
  const body=groups.map(([label,kinds])=>{
    const claims=reasoning.claims.filter(claim=>kinds.includes(claim.kind));
    return claims.length?`${label}\n${claims.map(claim=>`- ${claim.statement}`).join("\n")}`:"";
  }).filter(Boolean).join("\n\n");
  const limits=reasoning.limitations.length?`\n\nLIMITS\n${reasoning.limitations.map(item=>`- ${item}`).join("\n")}`:"";
  const provenanceText=provenance?`\n\nPROVENANCE\n- Scope: ${provenance.replayScopeId}\n- Physics: ${provenance.selectedPropositionIds.join(", ")||"none"}\n- Versions: ${provenance.selectedVersionIds.join(", ")||"none"}\n- Evidence: ${provenance.evidenceClassifications.map(item=>`${item.classificationId} (${item.state})`).join(", ")||"none"}`:"";
  return`${reasoning.summary}\n\n${body}${limits}${provenanceText}\n\nNo action was taken.`;
}
