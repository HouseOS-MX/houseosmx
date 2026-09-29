import type {PhysicsEvidenceClassification,PhysicsPropositionVersion,PhysicsRegistryEntry} from "@/domain/house-physics";

export type AtlasPhysicsMode="CURRENT"|"REPLAY";
export type AtlasReasoningClaimKind="FACT"|"GOVERNED_PHYSICS"|"INFERENCE"|"UNCERTAINTY"|"MISSING_INFORMATION"|"RECOMMENDATION";
export type AtlasClaimEpistemicStatus="ESTABLISHED"|"BOUNDED_INFERENCE"|"UNKNOWN"|"AMBIGUOUS"|"NOT_ESTABLISHED"|"HISTORICAL";
export type AtlasReasoningClaim={kind:AtlasReasoningClaimKind;epistemicStatus:AtlasClaimEpistemicStatus;statement:string;supportingClaimIds:string[]};
export type AtlasCausalityClassification="NON_CAUSAL"|"NOT_ESTABLISHED"|"ESTABLISHED";
export type AtlasRequiredFindingType="CONTRADICTION_DISCLOSURE"|"AMBIGUITY_DISCLOSURE"|"CAUSAL_UNCERTAINTY";
export type AtlasDerivedNumericFact={factId:string;literal:string;provenanceSupportIds:string[]};
export type AtlasRequiredFinding={obligationId:string;obligationType:AtlasRequiredFindingType;target:string;allowedClaimKinds:Array<"UNCERTAINTY"|"MISSING_INFORMATION">;requiredEpistemicStatus:"NOT_ESTABLISHED";contextualVisibleIds:string[];eligibleSupportIds:string[];allowedNumericLiterals:string[];explicitDerivedNumericFacts:AtlasDerivedNumericFact[];materiality:"MATERIAL"};
export type AtlasRequiredFindingOutput={obligationId:string;kind:"UNCERTAINTY"|"MISSING_INFORMATION";statement:string;epistemicStatus:"NOT_ESTABLISHED";supportIds:string[]};
export type AtlasGovernedReasoning={summary:string;claims:AtlasReasoningClaim[];requiredFindings:AtlasRequiredFindingOutput[];limitations:string[];causality:AtlasCausalityClassification;actionExecuted:false;operationalMutation:false;causalConclusion:false};
export type AtlasBoundedClaim={id:string;kind:"SCOPE"|"PROPOSITION"|"EVIDENCE"|"TOOL_RESULT";data:unknown};
export type AtlasDisclosureObligations={contradictingClaimIds:string[];ambiguousClaimIds:string[]};
export type AtlasOrdinaryClaimDisclosurePolicy={
  globalDisclosureSatisfiedBy:"REQUIRED_FINDINGS";
  narrowEvidenceReportsMayRelyOnRequiredFindings:true;
  broadConclusionRule:"QUALIFY_WHEN_MATERIAL_CONTRADICTION_EXISTS";
  affectedClaimKinds:Array<"FACT"|"GOVERNED_PHYSICS"|"INFERENCE"|"RECOMMENDATION">;
  requiredQualificationSemantics:string[];
};
export const atlasOrdinaryClaimDisclosurePolicy:AtlasOrdinaryClaimDisclosurePolicy={
  globalDisclosureSatisfiedBy:"REQUIRED_FINDINGS",
  narrowEvidenceReportsMayRelyOnRequiredFindings:true,
  broadConclusionRule:"QUALIFY_WHEN_MATERIAL_CONTRADICTION_EXISTS",
  affectedClaimKinds:["FACT","GOVERNED_PHYSICS","INFERENCE","RECOMMENDATION"],
  requiredQualificationSemantics:["CONTRADICTED","CONTESTED","BOUNDED","UNCERTAIN","NOT_ESTABLISHED"],
};
export const atlasCausalDisclosureContract={
  obligation:"CAUSAL_UNCERTAINTY_REQUIRED",
  triggerCausality:"NOT_ESTABLISHED",
  requiredClaimKinds:["UNCERTAINTY","MISSING_INFORMATION"],
  requiredEpistemicStatus:"NOT_ESTABLISHED",
  requiredSemantics:["NOT_ESTABLISHED","NOT_SUPPORTED","UNKNOWN","CANNOT_BE_ESTABLISHED"],
  canonicalSupportOnly:true,
} as const;
export type AtlasCausalDisclosureObligation={
  obligation:typeof atlasCausalDisclosureContract.obligation;
  triggerCausality:typeof atlasCausalDisclosureContract.triggerCausality;
  causality:"NOT_ESTABLISHED";
  materialCausalHypothesis:string;
  requiredClaimKinds:Array<"UNCERTAINTY"|"MISSING_INFORMATION">;
  requiredEpistemicStatus:"NOT_ESTABLISHED";
  requiredSemantics:Array<"NOT_ESTABLISHED"|"NOT_SUPPORTED"|"UNKNOWN"|"CANNOT_BE_ESTABLISHED">;
  canonicalSupportOnly:true;
  canonicalSupportClaimIds:string[];
};
export type AtlasEvidenceProvenanceState="ACTIVE"|"CORRECTED"|"SUPERSEDED";
export type AtlasEpistemicObligation="CURRENT_FACT_ALLOWED"|"NOT_CURRENT_FACT"|"UNCERTAINTY_REQUIRED"|"MISSING_INFORMATION_REQUIRED"|"HISTORICAL_ONLY";
export type AtlasClaimSupportUse={kind:AtlasReasoningClaimKind;epistemicStatuses:AtlasClaimEpistemicStatus[]};
export type AtlasClaimSupportEligibility={
  claimId:string;
  claimKind:"PROPOSITION"|"EVIDENCE";
  propertyId:string|null;
  active:boolean|null;
  provenanceState:AtlasEvidenceProvenanceState|null;
  relation:PhysicsEvidenceClassification["relation"]|null;
  sourceTruthKind:string|null;
  usableAsCurrentFact:boolean;
  cutoffValid:boolean;
  obligations:AtlasEpistemicObligation[];
  allowedUses:AtlasClaimSupportUse[];
};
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
  cutoffValid:true;
  propertyId:string;
  obligations:AtlasEpistemicObligation[];
  allowedUses:AtlasClaimSupportUse[];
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
  claimSupportEligibility:AtlasClaimSupportEligibility[];
  causalDisclosureContract:typeof atlasCausalDisclosureContract;
  draftsExcluded:true;
  causalConclusion:false;
};

const isoWithZone=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const canonicalSupportId=/^(?:physics:[^\s:]+:v\d+|physics-evidence:[^\s:]+)$/;
const materialCausalLanguage=/\b(?:caus(?:e|ed|es|al|ality)|because of|led to|resulted in)\b/i;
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

export function extractAtlasMaterialCausalHypothesis(request:string){
  const quoted=[...request.matchAll(/["“‘']([^"”’']+)["”’']/g)].map(match=>clean(match[1])).find(value=>materialCausalLanguage.test(value));
  if(quoted)return quoted.slice(0,400);
  const clause=request.split(/(?<=[.!?])\s+|[\r\n]+/).map(clean).find(value=>materialCausalLanguage.test(value));
  return clause?.slice(0,400)||null;
}

export function deriveAtlasCausalDisclosureObligation(request:string,boundedClaims:AtlasBoundedClaim[]):AtlasCausalDisclosureObligation|null{
  const materialCausalHypothesis=extractAtlasMaterialCausalHypothesis(request);
  if(!materialCausalHypothesis)return null;
  const hasGovernedCausalSupport=boundedClaims.some(claim=>canonicalSupportId.test(claim.id)&&/causal[_a-z]*":true/i.test(JSON.stringify(claim.data)));
  if(hasGovernedCausalSupport)return null;
  return{
    obligation:atlasCausalDisclosureContract.obligation,
    triggerCausality:atlasCausalDisclosureContract.triggerCausality,
    causality:"NOT_ESTABLISHED",
    materialCausalHypothesis,
    requiredClaimKinds:[...atlasCausalDisclosureContract.requiredClaimKinds],
    requiredEpistemicStatus:atlasCausalDisclosureContract.requiredEpistemicStatus,
    requiredSemantics:[...atlasCausalDisclosureContract.requiredSemantics],
    canonicalSupportOnly:true,
    canonicalSupportClaimIds:boundedClaims.filter(claim=>canonicalSupportId.test(claim.id)&&claim.kind!=="TOOL_RESULT").map(claim=>claim.id).sort(),
  };
}

function stableFindingHash(value:string){
  let hash=0x811c9dc5;
  for(let index=0;index<value.length;index++){hash^=value.charCodeAt(index);hash=Math.imul(hash,0x01000193)}
  return(hash>>>0).toString(16).padStart(8,"0");
}

export function deriveAtlasRequiredFindings(request:string,boundedClaims:AtlasBoundedClaim[],derivedFacts:Record<string,AtlasDerivedNumericFact[]>={}):AtlasRequiredFinding[]{
  const obligations=deriveAtlasDisclosureObligations(boundedClaims),required:AtlasRequiredFinding[]=[],supportEligibility=new Map(deriveAtlasClaimSupportEligibility(boundedClaims).map(item=>[item.claimId,item]));
  const finding=(obligationId:string,obligationType:AtlasRequiredFindingType,target:string,visibleCanonicalIds:string[]):AtlasRequiredFinding=>{
    const allowedClaimKinds:Array<"UNCERTAINTY"|"MISSING_INFORMATION">=["UNCERTAINTY","MISSING_INFORMATION"],requiredEpistemicStatus="NOT_ESTABLISHED" as const;
    const contextualVisibleIds=[...new Set(visibleCanonicalIds)].sort();
    const eligibleSupportIds=contextualVisibleIds.filter(id=>{
      const eligibility=supportEligibility.get(id);
      return Boolean(eligibility)&&allowedClaimKinds.some(kind=>eligibility!.allowedUses.some(use=>use.kind===kind&&use.epistemicStatuses.includes(requiredEpistemicStatus)));
    });
    if(!eligibleSupportIds.length)throw new Error(`REQUIRED_FINDING_NO_ELIGIBLE_SUPPORT: ${obligationId}`);
    const explicitDerivedNumericFacts=(derivedFacts[obligationId]||[]).map(fact=>{
      const literals=extractAtlasSemanticNumericLiterals(fact.literal);
      if(!fact.factId||literals.length!==1)throw new Error(`Atlas derived numeric fact ${fact.factId||"unknown"} must contain exactly one semantic numeric literal.`);
      if(!fact.provenanceSupportIds.length||fact.provenanceSupportIds.some(id=>!eligibleSupportIds.includes(id)))throw new Error(`Atlas derived numeric fact ${fact.factId} cites support outside eligible support for obligation ${obligationId}.`);
      return{...fact,literal:literals[0],provenanceSupportIds:[...new Set(fact.provenanceSupportIds)].sort()};
    });
    return{obligationId,obligationType,target,allowedClaimKinds,requiredEpistemicStatus,contextualVisibleIds,eligibleSupportIds,allowedNumericLiterals:deriveAtlasAllowedNumericLiterals(eligibleSupportIds.map(id=>boundedClaims.find(claim=>claim.id===id)?.data)),explicitDerivedNumericFacts,materiality:"MATERIAL"};
  };
  for(const id of obligations.contradictingClaimIds){const obligationId=`CONTRADICTION_DISCLOSURE:${id}`;required.push(finding(obligationId,"CONTRADICTION_DISCLOSURE",`Disclose the material contradiction carried by ${id}.`,[id]))}
  for(const id of obligations.ambiguousClaimIds){const obligationId=`AMBIGUITY_DISCLOSURE:${id}`;required.push(finding(obligationId,"AMBIGUITY_DISCLOSURE",`Disclose the material ambiguity carried by ${id}.`,[id]))}
  const causal=deriveAtlasCausalDisclosureObligation(request,boundedClaims);
  if(causal){const obligationId=`CAUSAL_UNCERTAINTY:${stableFindingHash(`${causal.materialCausalHypothesis}\n${causal.canonicalSupportClaimIds.join("\n")}`)}`;required.push(finding(obligationId,"CAUSAL_UNCERTAINTY",causal.materialCausalHypothesis,[...causal.canonicalSupportClaimIds]))}
  return required.sort((left,right)=>left.obligationId.localeCompare(right.obligationId));
}

function evidenceAllowedUses(input:{active:boolean;concrete:boolean;usableAsCurrentFact:boolean}){
  if(!input.active)return[
    ...(input.concrete?[{kind:"FACT" as const,epistemicStatuses:["HISTORICAL" as const]}]:[]),
    {kind:"UNCERTAINTY" as const,epistemicStatuses:["HISTORICAL" as const]},
    {kind:"MISSING_INFORMATION" as const,epistemicStatuses:["HISTORICAL" as const]},
  ];
  if(input.usableAsCurrentFact)return[
    {kind:"FACT" as const,epistemicStatuses:["ESTABLISHED" as const]},
    {kind:"INFERENCE" as const,epistemicStatuses:["BOUNDED_INFERENCE" as const]},
    {kind:"UNCERTAINTY" as const,epistemicStatuses:["UNKNOWN" as const,"AMBIGUOUS" as const,"NOT_ESTABLISHED" as const]},
    {kind:"MISSING_INFORMATION" as const,epistemicStatuses:["UNKNOWN" as const,"AMBIGUOUS" as const,"NOT_ESTABLISHED" as const]},
    {kind:"RECOMMENDATION" as const,epistemicStatuses:["BOUNDED_INFERENCE" as const]},
  ];
  return[
    {kind:"UNCERTAINTY" as const,epistemicStatuses:["UNKNOWN" as const,"AMBIGUOUS" as const,"NOT_ESTABLISHED" as const]},
    {kind:"MISSING_INFORMATION" as const,epistemicStatuses:["UNKNOWN" as const,"AMBIGUOUS" as const,"NOT_ESTABLISHED" as const]},
  ];
}

function evidenceObligations(classification:PhysicsEvidenceClassification,active:boolean,usableAsCurrentFact:boolean):AtlasEpistemicObligation[]{
  if(!active)return["HISTORICAL_ONLY","NOT_CURRENT_FACT"];
  if(usableAsCurrentFact)return["CURRENT_FACT_ALLOWED"];
  const obligations:AtlasEpistemicObligation[]=["NOT_CURRENT_FACT"];
  if(classification.sourceTruth.kind==="MISSING")obligations.push("MISSING_INFORMATION_REQUIRED");
  if(classification.sourceTruth.kind==="UNKNOWN"||classification.relation==="AMBIGUOUS")obligations.push("UNCERTAINTY_REQUIRED");
  return obligations;
}

export function projectAtlasEvidenceState(classifications:PhysicsEvidenceClassification[],cutoffMs:number){
  const available=classifications.filter(item=>time(item.classifiedAt)<=cutoffMs).sort((a,b)=>time(a.classifiedAt)-time(b.classifiedAt));
  const superseded=new Set(available.map(item=>item.supersedesClassificationId).filter((id):id is string=>Boolean(id)));
  return available.map(classification=>{
    const active=!superseded.has(classification.id);
    const provenanceState:AtlasEvidenceProvenanceState=!active?"SUPERSEDED":classification.supersedesClassificationId?"CORRECTED":"ACTIVE";
    const concrete=classification.sourceTruth.kind!=="UNKNOWN"&&classification.sourceTruth.kind!=="MISSING";
    const usableAsCurrentFact=active&&concrete&&(classification.relation==="SUPPORTS"||classification.relation==="CONTRADICTS");
    return{classification,active,provenanceState,usableAsCurrentFact,claimId:`physics-evidence:${classification.id}`,cutoffValid:true as const,propertyId:classification.propertyId,obligations:evidenceObligations(classification,active,usableAsCurrentFact),allowedUses:evidenceAllowedUses({active,concrete,usableAsCurrentFact})};
  });
}

const propositionAllowedUses:AtlasClaimSupportUse[]=[
  {kind:"GOVERNED_PHYSICS",epistemicStatuses:["ESTABLISHED","HISTORICAL"]},
  {kind:"INFERENCE",epistemicStatuses:["BOUNDED_INFERENCE"]},
  {kind:"UNCERTAINTY",epistemicStatuses:["UNKNOWN","AMBIGUOUS","NOT_ESTABLISHED","HISTORICAL"]},
  {kind:"MISSING_INFORMATION",epistemicStatuses:["UNKNOWN","AMBIGUOUS","NOT_ESTABLISHED","HISTORICAL"]},
  {kind:"RECOMMENDATION",epistemicStatuses:["BOUNDED_INFERENCE"]},
];

export function deriveAtlasClaimSupportEligibility(boundedClaims:AtlasBoundedClaim[]):AtlasClaimSupportEligibility[]{
  const eligibility:AtlasClaimSupportEligibility[]=[];
  for(const claim of boundedClaims){
    const data=record(claim.data);
    if(claim.kind==="PROPOSITION"){
      eligibility.push({claimId:claim.id,claimKind:"PROPOSITION",propertyId:stringValue(data?.propertyId)||null,active:null,provenanceState:null,relation:null,sourceTruthKind:null,usableAsCurrentFact:false,cutoffValid:true,obligations:["NOT_CURRENT_FACT"],allowedUses:propositionAllowedUses});
      continue;
    }
    if(claim.kind!=="EVIDENCE"||!data)continue;
    const active=data.active!==false,provenanceState=(stringValue(data.provenanceState)||(!active?"SUPERSEDED":stringValue(data.supersedesClassificationId)?"CORRECTED":"ACTIVE")) as AtlasEvidenceProvenanceState;
    const relation=stringValue(data.relation) as PhysicsEvidenceClassification["relation"],sourceTruth=record(data.sourceTruth),sourceTruthKind=stringValue(sourceTruth?.kind),concrete=new Set(["BOOLEAN","NUMBER","TEXT"]).has(sourceTruthKind);
    const usableAsCurrentFact=data.usableAsCurrentFact===true&&active&&concrete&&(relation==="SUPPORTS"||relation==="CONTRADICTS");
    const classification={...data,relation,sourceTruth:sourceTruth||{kind:"UNKNOWN"}} as unknown as PhysicsEvidenceClassification;
    eligibility.push({claimId:claim.id,claimKind:"EVIDENCE",propertyId:stringValue(data.propertyId)||null,active,provenanceState,relation,sourceTruthKind:sourceTruthKind||null,usableAsCurrentFact,cutoffValid:data.cutoffValid!==false,obligations:evidenceObligations(classification,active,usableAsCurrentFact),allowedUses:evidenceAllowedUses({active,concrete,usableAsCurrentFact})});
  }
  return eligibility.sort((a,b)=>a.claimId.localeCompare(b.claimId));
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
    const evidenceHistory=projectAtlasEvidenceState(entry.classifications.filter(item=>published.some(version=>version.version===item.propositionVersion)),cutoffMs);
    propositions.push({propositionId:entry.propositionId,propositionKey:entry.propositionKey,selectedVersion,publishedVersions:published,evidenceHistory,claimId:`physics:${entry.propositionId}:v${selectedVersion.version}`});
  }
  propositions.sort((a,b)=>a.selectedVersion.title.localeCompare(b.selectedVersion.title));
  const scope:AtlasBoundedClaim={id:`physics-scope:${options.mode.toLowerCase()}:${asOf}`,kind:"SCOPE",data:{mode:options.mode,asOf,replayCutoff:cutoff,draftsExcluded:true}};
  const claims:AtlasBoundedClaim[]=[scope];
  for(const proposition of propositions){
    claims.push({id:proposition.claimId,kind:"PROPOSITION",data:proposition.selectedVersion});
    for(const evidence of proposition.evidenceHistory)claims.push({id:evidence.claimId,kind:"EVIDENCE",data:{...evidence.classification,active:evidence.active,provenanceState:evidence.provenanceState,usableAsCurrentFact:evidence.usableAsCurrentFact,cutoffValid:evidence.cutoffValid}});
  }
  return{mode:options.mode,asOf,replayCutoff:cutoff,propositions,claims,claimSupportEligibility:deriveAtlasClaimSupportEligibility(claims),causalDisclosureContract:atlasCausalDisclosureContract,draftsExcluded:true,causalConclusion:false};
}

const structuralNumericKey=/(?:^|_)(?:id|ids|key|keys|ref|refs|at|date|time|timestamp|version|versions|year|month|day)$/i;
const dateOrTime=/\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g;
const alphaNumericIdentifier=/\b(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]+\b/g;
const canonicalReference=/\b(?:physics-evidence|physics|physics-scope|required|obligation|claim|proposition|version|fixture):[A-Za-z0-9_.:-]+/gi;
const uuidReference=/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
// Reference labels identify records, not quantities. A unit/currency/percent
// immediately following the number keeps the occurrence material and fail-closed.
const labeledReference=/\b(?:evidence|claim|version|obligation|reference|ref|line|fixture)(?:\s+(?:id|identifier|suffix|reference|record))?\s*(?:[:#]\s*|\s+)(?:\.\.\.|…)?\d+\b(?![\d.%]|\s*(?:guests?|orders?|sales|items?|beds?|rooms?|percent|pace|observations?|units?|dollars?|pesos?|MXN|USD)\b)/gi;
const semanticNumber=/(?:MX\$|US\$|USD\s*|MXN\s*|\$|€|£)?[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%?/gi;

export function normalizeAtlasNumericLiteral(value:string){
  const compact=value.trim().replace(/\s+/g,"");
  const prefix=/^(MX\$|US\$|USD|MXN|\$|€|£)/i.exec(compact)?.[1]?.toUpperCase()||"";
  const percent=compact.endsWith("%"),body=compact.slice(prefix.length,percent?-1:undefined).replace(/,/g,"");
  const numeric=Number(body);if(!Number.isFinite(numeric))return compact.toLowerCase();
  const normalized=Object.is(numeric,-0)?"0":String(numeric);
  return`${prefix}${normalized}${percent?"%":""}`;
}

export type AtlasNumericOccurrence={literal:string;start:number;end:number;classification:"MATERIAL_QUANTITATIVE"|"STRUCTURAL_REFERENCE";referenceKind:"CANONICAL_ID"|"UUID"|"EVIDENCE_LABEL"|"VERSION_REFERENCE"|"DATE_REFERENCE"|"ENCODED_IDENTIFIER"|"ORDINARY_PROSE"};
export function classifyAtlasNumericOccurrences(value:string):AtlasNumericOccurrence[]{
  const spans:Array<{start:number;end:number;referenceKind:AtlasNumericOccurrence["referenceKind"]}>=[];
  const structuralDates=new RegExp(`\\b(?:as of|cutoff|timestamp|reference time)\\s*:?\\s*${dateOrTime.source}`,"gi");
  const patterns:Array<[RegExp,AtlasNumericOccurrence["referenceKind"]]>=[[canonicalReference,"CANONICAL_ID"],[uuidReference,"UUID"],[structuralDates,"DATE_REFERENCE"],[labeledReference,"VERSION_REFERENCE"],[alphaNumericIdentifier,"ENCODED_IDENTIFIER"]];
  for(const [pattern,kind] of patterns)for(const match of value.matchAll(new RegExp(pattern.source,pattern.flags))){
    const start=match.index!,end=start+match[0].length;
    if(spans.some(span=>start<span.end&&end>span.start))continue;
    // An ID must be lexically encoded; a quantity stuck to a measurement word
    // must not become a reference simply because it is alphanumeric.
    if(kind==="ENCODED_IDENTIFIER"&&/^\d+(?:observations?|guests?|orders?|items?|units?|percent)$/i.test(match[0]))continue;
    spans.push({start,end,referenceKind:kind==="VERSION_REFERENCE"&&/^evidence\b/i.test(match[0])?"EVIDENCE_LABEL":kind});
  }
  const masked=value.split("");
  const occurrences:AtlasNumericOccurrence[]=[];
  for(const span of spans){
    for(const match of value.slice(span.start,span.end).matchAll(/\d+/g))occurrences.push({literal:normalizeAtlasNumericLiteral(match[0]),start:span.start+match.index!,end:span.start+match.index!+match[0].length,classification:"STRUCTURAL_REFERENCE",referenceKind:span.referenceKind});
    for(let index=span.start;index<span.end;index++)masked[index]=" ";
  }
  for(const match of masked.join("").matchAll(new RegExp(semanticNumber.source,semanticNumber.flags)))occurrences.push({literal:normalizeAtlasNumericLiteral(match[0]),start:match.index!,end:match.index!+match[0].length,classification:"MATERIAL_QUANTITATIVE",referenceKind:"ORDINARY_PROSE"});
  return occurrences.sort((a,b)=>a.start-b.start);
}
export function extractAtlasSemanticNumericLiterals(value:string){return[...new Set(classifyAtlasNumericOccurrences(value).filter(item=>item.classification==="MATERIAL_QUANTITATIVE").map(item=>item.literal))]}

export const atlasMaterialCausalLanguageContract={permitted:["SUPPORTED_ASSOCIATION","CONTRADICTION","UNCERTAINTY","CAUSALITY_NOT_ESTABLISHED"],prohibited:["caused","causes","leads to","drives","results in","because of","attributable to","led to","resulted in","triggers","produces"],scope:"SUMMARY_AND_LIMITATIONS"} as const;
/** Clause-local framing: a denial elsewhere cannot sanitize an affirmative cause. */
export function atlasHasEstablishedCausalAssertion(text:string){
  const causal=/\b(?:caused|causes|cause|leads? to|led to|drives?|drove|results? in|resulted in|because of|attributable to|triggers?|triggered|produces?|produced|brings? about|brought about|responsible for)\b/gi;
  return text.split(/[.!?;\n]|\b(?:but|however|yet)\b/i).some(clause=>[...clause.matchAll(causal)].some(match=>{
    const before=clause.slice(0,match.index),after=clause.slice(match.index!+match[0].length);
    if(/\b(?:may|might|could|can potentially|possibly|potentially)\s+(?:\w+\s+){0,2}$|\b(?:does not|did not|do not|cannot|can't|is not|was not|not)\s*$/i.test(before))return false;
    if(/^\s*(?:is|was|has been)?\s*not\b/i.test(after))return false;
    if(/\b(?:whether|if|hypothesis|claim|question|possibility|assertion)\b/i.test(before)&&/\b(?:not established|not supported|unknown|cannot be established|unproven|unverified)\b/i.test(clause))return false;
    return true;
  }));
}

function collectAtlasSemanticNumericLiterals(value:unknown,key="",output:string[]=[]):string[]{
  const normalizedKey=key.replace(/([a-z])([A-Z])/g,"$1_$2").toLowerCase();
  if(structuralNumericKey.test(normalizedKey))return output;
  if(typeof value==="number"&&Number.isFinite(value)){output.push(normalizeAtlasNumericLiteral(String(value)));return output}
  if(typeof value==="string"){output.push(...extractAtlasSemanticNumericLiterals(value));return output}
  if(Array.isArray(value)){for(const item of value)collectAtlasSemanticNumericLiterals(item,key,output);return output}
  if(value&&typeof value==="object")for(const [childKey,childValue] of Object.entries(value))collectAtlasSemanticNumericLiterals(childValue,childKey,output);
  return output;
}

export function deriveAtlasAllowedNumericLiterals(values:unknown[]){return[...new Set(values.flatMap(value=>collectAtlasSemanticNumericLiterals(value)))].sort()}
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

const conflictQualification=/contradict|conflict|counterexample|weakens|argues against|contested|bounded|uncertain|not established/i;
const broadConclusion=/\b(?:establish(?:es|ed)?|prov(?:e|es|ed)|demonstrat(?:e|es|ed)|confirm(?:s|ed)?|always|universally|inevitably|necessarily|increase[sd]?|decrease[sd]?|predict(?:s|ed)?|determin(?:e|es|ed)|guarantee(?:s|d)?|pattern (?:holds|applies))\b/i;
function propositionIdentity(claim:AtlasBoundedClaim){const data=record(claim.data);return clean(data?.propositionId)||clean(data?.id)}
function hasMaterialContradictionForSources(sources:AtlasBoundedClaim[],boundedClaims:AtlasBoundedClaim[]){
  const propositionIds=new Set(sources.map(propositionIdentity).filter(Boolean));
  if(!propositionIds.size)return false;
  return boundedClaims.some(claim=>{
    if(claim.kind!=="EVIDENCE")return false;
    const data=record(claim.data);
    return Boolean(data)&&data!.active!==false&&data!.provenanceState!=="SUPERSEDED"&&data!.relation==="CONTRADICTS"&&propositionIds.has(clean(data!.propositionId));
  });
}

export function validateAtlasGovernedReasoning(value:unknown,boundedClaims:AtlasBoundedClaim[],requiredFindingContract?:AtlasRequiredFinding[]):AtlasGovernedReasoning{
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Atlas governed reasoning is not an object.");
  const input=value as Record<string,unknown>;
  const summary=clean(input.summary),limitations=Array.isArray(input.limitations)?input.limitations.map(clean).filter(Boolean):[];
  const causality=clean(input.causality) as AtlasCausalityClassification;
  if(!summary)throw new Error("Atlas governed reasoning requires a summary.");
  if(!new Set<AtlasCausalityClassification>(["NON_CAUSAL","NOT_ESTABLISHED","ESTABLISHED"]).has(causality))throw new Error("Atlas governed reasoning requires a valid causality classification.");
  if(input.actionExecuted!==false||input.operationalMutation!==false||input.causalConclusion!==false)throw new Error("Atlas governed reasoning crossed a read-only or causal boundary.");
  if(!Array.isArray(input.claims)||!input.claims.length)throw new Error("Atlas governed reasoning requires bounded claims.");
  const expected=requiredFindingContract?[...requiredFindingContract].sort((a,b)=>a.obligationId.localeCompare(b.obligationId)):null;
  const hasRequiredContradiction=Boolean(expected?.some(item=>item.obligationType==="CONTRADICTION_DISCLOSURE"));
  const available=new Map(boundedClaims.map(claim=>[claim.id,claim]));
  const supportEligibility=new Map(deriveAtlasClaimSupportEligibility(boundedClaims).map(item=>[item.claimId,item]));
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
    if(new Set(supportingClaimIds).size!==supportingClaimIds.length)throw new Error(`Atlas claim ${index+1} cites duplicate support claim IDs.`);
    const sources=supportingClaimIds.map(id=>{if(!canonicalSupportId.test(id))throw new Error(`Atlas claim ${index+1} cites a non-canonical support claim ID.`);const claim=available.get(id);if(!claim)throw new Error(`Atlas claim ${index+1} cites unknown claim ID ${id}.`);if(claim.kind==="TOOL_RESULT")throw new Error(`Atlas claim ${index+1} cites a non-canonical tool-call claim ID.`);return claim});
    const allowedNumbers=new Set(deriveAtlasAllowedNumericLiterals(sources.map(source=>source.data)));
    for(const number of extractAtlasSemanticNumericLiterals(statement))if(!allowedNumbers.has(number))throw new Error(`Atlas claim ${index+1} contains an unsupported numeric literal ${number}. Allowed numeric literals: ${[...allowedNumbers].join(", ")||"none"}. Allowed support IDs: ${supportingClaimIds.join(", ")}.`);
    const evidenceSources=sources.filter(source=>source.kind==="EVIDENCE").map(source=>record(source.data)).filter((source):source is Record<string,unknown>=>Boolean(source));
    const unknown=evidenceSources.some(source=>/\"kind\":\"(?:unknown|missing)\"/.test(sourceText(source)));
    const superseded=evidenceSources.some(source=>source.active===false||source.provenanceState==="SUPERSEDED");
    const unusable=evidenceSources.some(source=>source.usableAsCurrentFact===false||source.active===false||/\"kind\":\"(?:unknown|missing)\"/.test(sourceText(source))||source.relation==="AMBIGUOUS"||source.relation==="NOT_APPLICABLE");
    const historical=epistemicStatus==="HISTORICAL"&&/historical|previously|formerly|at that time|as of/i.test(statement)&&superseded&&!unknown;
    const currentMaterial=kind==="FACT"||kind==="INFERENCE"||kind==="RECOMMENDATION"||kind==="GOVERNED_PHYSICS";
    if(unknown&&currentMaterial)throw new Error(`Atlas claim ${index+1} converts unknown evidence into fact; epistemic support eligibility rejects this use.`);
    if(superseded&&currentMaterial&&!historical)throw new Error(`Atlas claim ${index+1} promotes superseded evidence to current fact; epistemic support eligibility rejects this use.`);
    if(unusable&&currentMaterial&&!historical)throw new Error(`Atlas claim ${index+1} uses evidence that is not usable as a current fact; epistemic support eligibility rejects this use.`);
    if(kind==="GOVERNED_PHYSICS"&&!sources.some(source=>source.kind==="PROPOSITION"))throw new Error(`Atlas claim ${index+1} uses GOVERNED_PHYSICS without proposition/version support.`);
    for(const source of sources){
      const eligibility=supportEligibility.get(source.id);
      if(!eligibility)throw new Error(`Atlas claim ${index+1} has no support-eligibility contract for ${source.id}.`);
      if(!eligibility.allowedUses.some(use=>use.kind===kind&&use.epistemicStatuses.includes(epistemicStatus)))throw new Error(`Atlas claim ${index+1} uses ${source.id} outside its epistemic support eligibility for ${kind}/${epistemicStatus}.`);
    }
    const causalLanguage=/\b(?:caused|causes|because of|led to|resulted in)\b/i.test(statement);
    const explicitlyNotEstablished=(kind==="UNCERTAINTY"||kind==="MISSING_INFORMATION")&&/not established|not supported|unknown|cannot be established/i.test(statement);
    const causalSupport=sources.some(source=>/causal[_a-z]*\":true/.test(sourceText(source.data)));
    if(causalLanguage&&!explicitlyNotEstablished&&!causalSupport)throw new Error(`Atlas claim ${index+1} asserts unsupported causality.`);
    if(causalLanguage&&explicitlyNotEstablished)explicitlyUnestablishedCausalClaim=true;
    if(causalLanguage&&!explicitlyNotEstablished&&causalSupport)establishedCausalClaim=true;
    const conflict=sources.some(source=>/\"relation\":\"(?:contradicts|ambiguous)\"/.test(sourceText(source.data)));
    if(!hasRequiredContradiction&&conflict&&(kind==="FACT"||kind==="GOVERNED_PHYSICS")&&!/contradict|ambiguous|mixed|uncertain|contested/i.test(statement))throw new Error(`Atlas claim ${index+1} hides conflicting evidence.`);
    const materialKind=atlasOrdinaryClaimDisclosurePolicy.affectedClaimKinds.includes(kind as typeof atlasOrdinaryClaimDisclosurePolicy.affectedClaimKinds[number]);
    if(hasRequiredContradiction&&materialKind&&broadConclusion.test(statement)&&hasMaterialContradictionForSources(sources,boundedClaims)&&!conflictQualification.test(statement))throw new Error(`Atlas claim ${index+1} hides conflicting evidence in a broad conclusion.`);
    return{kind,epistemicStatus,statement,supportingClaimIds};
  });
  const rawFindings=Array.isArray(input.requiredFindings)?input.requiredFindings:[];
  if(expected&&!Array.isArray(input.requiredFindings))throw new Error("Atlas governed reasoning requires the deterministic required findings array.");
  const expectedById=new Map(expected?.map(item=>[item.obligationId,item])||[]),seen=new Set<string>();
  const requiredFindings=rawFindings.map((raw,index)=>{
    const row=record(raw);if(!row)throw new Error(`Atlas required finding ${index+1} is invalid.`);
    const obligationId=clean(row.obligationId),contract=expectedById.get(obligationId),kind=clean(row.kind) as "UNCERTAINTY"|"MISSING_INFORMATION",epistemicStatus=clean(row.epistemicStatus) as "NOT_ESTABLISHED",statement=clean(row.statement);
    if(expected&&!contract)throw new Error(`Atlas required finding ${index+1} invents obligation ${obligationId||"<missing>"}.`);
    if(seen.has(obligationId))throw new Error(`Atlas required finding ${index+1} duplicates obligation ${obligationId}.`);seen.add(obligationId);
    if(!statement||!new Set(["UNCERTAINTY","MISSING_INFORMATION"]).has(kind)||epistemicStatus!=="NOT_ESTABLISHED")throw new Error(`Atlas required finding ${index+1} is invalid.`);
    const supportIds=Array.isArray(row.supportIds)?row.supportIds.map(clean).filter(Boolean):[];
    if(!supportIds.length)throw new Error(`Atlas required finding ${obligationId} has no bounded support.`);
    if(new Set(supportIds).size!==supportIds.length)throw new Error(`Atlas required finding ${obligationId} cites duplicate support claim IDs.`);
    const sources=supportIds.map(id=>{if(!canonicalSupportId.test(id))throw new Error(`Atlas required finding ${obligationId} cites a non-canonical support claim ID.`);const claim=available.get(id);if(!claim)throw new Error(`Atlas required finding ${obligationId} cites unknown claim ID ${id}.`);if(claim.kind==="TOOL_RESULT")throw new Error(`Atlas required finding ${obligationId} cites a non-canonical tool-call claim ID.`);return claim});
    if(contract){const eligible=new Set(contract.eligibleSupportIds);if(supportIds.some(id=>!eligible.has(id)))throw new Error(`Atlas required finding ${obligationId} cites support outside its eligible support set.`)}
    const allowedNumbers=new Set(contract?[...contract.allowedNumericLiterals,...contract.explicitDerivedNumericFacts.map(fact=>fact.literal)]:deriveAtlasAllowedNumericLiterals(sources.map(source=>source.data)));
    for(const number of extractAtlasSemanticNumericLiterals(statement))if(!allowedNumbers.has(number))throw new Error(`Atlas required finding ${obligationId} contains unsupported numeric literal ${number}. Allowed numeric literals: ${[...allowedNumbers].join(", ")||"none"}. Eligible support IDs: ${(contract?.eligibleSupportIds||supportIds).join(", ")}.`);
    for(const source of sources){const eligibility=supportEligibility.get(source.id);if(!eligibility?.allowedUses.some(use=>use.kind===kind&&use.epistemicStatuses.includes(epistemicStatus)))throw new Error(`Atlas required finding ${obligationId} uses ${source.id} outside its epistemic support eligibility.`)}
    if(contract){
      if(!contract.allowedClaimKinds.includes(kind))throw new Error(`Atlas required finding ${obligationId} uses the wrong claim kind.`);
      if(epistemicStatus!==contract.requiredEpistemicStatus)throw new Error(`Atlas required finding ${obligationId} uses the wrong epistemic status.`);
      if(contract.obligationType==="CONTRADICTION_DISCLOSURE"&&!/contradict|conflict|counterexample|weakens|argues against|contested/i.test(statement))throw new Error(`Atlas required finding ${obligationId} does not disclose the contradiction.`);
      if(contract.obligationType==="AMBIGUITY_DISCLOSURE"&&!/ambiguous|uncertain|mixed|unsettled|not established|unknown/i.test(statement))throw new Error(`Atlas required finding ${obligationId} does not disclose the ambiguity.`);
      if(contract.obligationType==="CAUSAL_UNCERTAINTY"){
        if(!(/\b(?:caused|causes|because of|led to|resulted in|causal|causality)\b/i.test(statement)&&/not established|not supported|unknown|cannot be established/i.test(statement)))throw new Error(`Atlas required finding ${obligationId} does not explicitly address causal uncertainty.`);
        explicitlyUnestablishedCausalClaim=true;
      }
    }
    return{obligationId,kind,statement,epistemicStatus,supportIds};
  });
  if(expected)for(const contract of expected)if(!seen.has(contract.obligationId))throw new Error(`Atlas governed reasoning is missing required obligation ${contract.obligationId}.`);
  if(expected&&rawFindings.length!==expected.length)throw new Error(`Atlas governed reasoning returned ${rawFindings.length} required findings; expected ${expected.length}.`);
  if(!expected){
    const obligations=deriveAtlasDisclosureObligations(boundedClaims);
    for(const id of obligations.contradictingClaimIds)if(!claims.some(claim=>validatesDisclosure(claim,id,"CONTRADICTS")))throw new Error(`Atlas reasoning fails required CONTRADICTS disclosure for ${id}.`);
    for(const id of obligations.ambiguousClaimIds)if(!claims.some(claim=>validatesDisclosure(claim,id,"AMBIGUOUS")))throw new Error(`Atlas reasoning fails required AMBIGUOUS disclosure for ${id}.`);
  }
  if(expected?.some(item=>item.obligationType==="CAUSAL_UNCERTAINTY")&&causality!=="NOT_ESTABLISHED")throw new Error("Atlas causal uncertainty obligation requires causality NOT_ESTABLISHED.");
  if(causality==="NOT_ESTABLISHED"&&!explicitlyUnestablishedCausalClaim)throw new Error("Atlas causality NOT_ESTABLISHED requires an explicit causal uncertainty claim.");
  if(causality==="ESTABLISHED"&&!establishedCausalClaim)throw new Error("Atlas causality ESTABLISHED requires governed causal evidence.");
  if(causality==="NON_CAUSAL"&&(explicitlyUnestablishedCausalClaim||establishedCausalClaim))throw new Error("Atlas causal reasoning requires an explicit causality classification.");
  if(causality!=="ESTABLISHED"&&atlasHasEstablishedCausalAssertion(summary))throw new Error("Atlas summary asserts unsupported causality.");
  limitations.forEach((limitation,index)=>{if(causality!=="ESTABLISHED"&&atlasHasEstablishedCausalAssertion(limitation))throw new Error(`Atlas limitation ${index+1} asserts unsupported causality.`)});
  const materialNumbers=new Set([...claims.flatMap(claim=>extractAtlasSemanticNumericLiterals(claim.statement)),...requiredFindings.flatMap(finding=>extractAtlasSemanticNumericLiterals(finding.statement))]);
  for(const number of extractAtlasSemanticNumericLiterals(summary))if(!materialNumbers.has(number))throw new Error(`Atlas summary contains an unsupported numeric literal ${number}. Material governed numeric literals: ${[...materialNumbers].join(", ")||"none"}.`);
  limitations.forEach((limitation,index)=>{for(const number of extractAtlasSemanticNumericLiterals(limitation))if(!materialNumbers.has(number))throw new Error(`Atlas limitation ${index+1} contains an unsupported numeric literal ${number}. Material governed numeric literals: ${[...materialNumbers].join(", ")||"none"}.`)});
  return{summary,claims,requiredFindings,limitations,causality,actionExecuted:false,operationalMutation:false,causalConclusion:false};
}

function materialReasoningClaims(reasoning:AtlasGovernedReasoning):AtlasReasoningClaim[]{return[...reasoning.claims,...reasoning.requiredFindings.map(item=>({kind:item.kind,epistemicStatus:item.epistemicStatus,statement:item.statement,supportingClaimIds:item.supportIds}))]}

export function buildAtlasReasoningProvenance(reasoning:AtlasGovernedReasoning,boundedClaims:AtlasBoundedClaim[]):AtlasReasoningProvenance{
  const scope=boundedClaims.find(claim=>claim.kind==="SCOPE");
  const scopeData=record(scope?.data);
  const turnMode=scopeData?.mode==="REPLAY"?"REPLAY":"CURRENT";
  const effectiveCutoff=stringValue(scopeData?.asOf);
  if(!scope||!effectiveCutoff)throw new Error("Atlas Physics reasoning is missing its bounded replay scope.");

  const materialClaims=materialReasoningClaims(reasoning),supportingBoundedClaimIds=[...new Set(materialClaims.flatMap(claim=>claim.supportingClaimIds))].sort();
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
  const hasUncertainty=materialClaims.some(claim=>claim.kind==="UNCERTAINTY"||claim.kind==="MISSING_INFORMATION");
  const hasInference=materialClaims.some(claim=>claim.kind==="INFERENCE");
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
  const materialClaims=materialReasoningClaims(reasoning);
  const groups:Array<[string,AtlasReasoningClaimKind[]]>=[
    ["FACTS",["FACT"]],
    ["HOUSE PHYSICS",["GOVERNED_PHYSICS"]],
    ["INFERENCE",["INFERENCE","RECOMMENDATION"]],
    ["UNKNOWN / NOT ESTABLISHED",["UNCERTAINTY","MISSING_INFORMATION"]],
  ];
  const body=groups.map(([label,kinds])=>{
    const claims=materialClaims.filter(claim=>kinds.includes(claim.kind));
    return claims.length?`${label}\n${claims.map(claim=>`- ${claim.statement}`).join("\n")}`:"";
  }).filter(Boolean).join("\n\n");
  const limits=reasoning.limitations.length?`\n\nLIMITS\n${reasoning.limitations.map(item=>`- ${item}`).join("\n")}`:"";
  const provenanceText=provenance?`\n\nPROVENANCE\n- Scope: ${provenance.replayScopeId}\n- Physics: ${provenance.selectedPropositionIds.join(", ")||"none"}\n- Versions: ${provenance.selectedVersionIds.join(", ")||"none"}\n- Evidence: ${provenance.evidenceClassifications.map(item=>`${item.classificationId} (${item.state})`).join(", ")||"none"}`:"";
  return`${reasoning.summary}\n\n${body}${limits}${provenanceText}\n\nNo action was taken.`;
}
