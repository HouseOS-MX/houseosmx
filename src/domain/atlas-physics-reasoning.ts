import type {PhysicsEvidenceClassification,PhysicsPropositionVersion,PhysicsRegistryEntry} from "@/domain/house-physics";

export type AtlasPhysicsMode="CURRENT"|"REPLAY";
export type AtlasReasoningClaimKind="FACT"|"GOVERNED_PHYSICS"|"INFERENCE"|"UNCERTAINTY"|"MISSING_INFORMATION"|"RECOMMENDATION";
export type AtlasReasoningClaim={kind:AtlasReasoningClaimKind;statement:string;supportingClaimIds:string[]};
export type AtlasGovernedReasoning={summary:string;claims:AtlasReasoningClaim[];limitations:string[];actionExecuted:false;operationalMutation:false;causalConclusion:false};
export type AtlasBoundedClaim={id:string;kind:"SCOPE"|"PROPOSITION"|"EVIDENCE"|"TOOL_RESULT";data:unknown};

export type AtlasPhysicsEvidenceView={
  classification:PhysicsEvidenceClassification;
  active:boolean;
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
  return available.map(classification=>({classification,active:!superseded.has(classification.id),claimId:`physics-evidence:${classification.id}`}));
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
    for(const evidence of proposition.evidenceHistory)claims.push({id:evidence.claimId,kind:"EVIDENCE",data:{...evidence.classification,active:evidence.active}});
  }
  return{mode:options.mode,asOf,replayCutoff:cutoff,propositions,claims,draftsExcluded:true,causalConclusion:false};
}

function numbers(value:string){return value.match(/-?\d+(?:[.,]\d+)*/g)?.map(item=>item.replace(/,/g,""))||[]}
function sourceText(value:unknown){return JSON.stringify(value).toLowerCase()}

export function validateAtlasGovernedReasoning(value:unknown,boundedClaims:AtlasBoundedClaim[]):AtlasGovernedReasoning{
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Atlas governed reasoning is not an object.");
  const input=value as Record<string,unknown>;
  const summary=clean(input.summary),limitations=Array.isArray(input.limitations)?input.limitations.map(clean).filter(Boolean):[];
  if(!summary)throw new Error("Atlas governed reasoning requires a summary.");
  if(input.actionExecuted!==false||input.operationalMutation!==false||input.causalConclusion!==false)throw new Error("Atlas governed reasoning crossed a read-only or causal boundary.");
  if(!Array.isArray(input.claims)||!input.claims.length)throw new Error("Atlas governed reasoning requires bounded claims.");
  const available=new Map(boundedClaims.map(claim=>[claim.id,claim]));
  const kinds=new Set<AtlasReasoningClaimKind>(["FACT","GOVERNED_PHYSICS","INFERENCE","UNCERTAINTY","MISSING_INFORMATION","RECOMMENDATION"]);
  const claims=input.claims.map((raw,index)=>{
    if(!raw||typeof raw!=="object"||Array.isArray(raw))throw new Error(`Atlas claim ${index+1} is invalid.`);
    const row=raw as Record<string,unknown>,kind=clean(row.kind) as AtlasReasoningClaimKind,statement=clean(row.statement);
    if(!kinds.has(kind)||!statement)throw new Error(`Atlas claim ${index+1} is invalid.`);
    const supportingClaimIds=Array.isArray(row.supportingClaimIds)?row.supportingClaimIds.map(clean).filter(Boolean):[];
    if(!supportingClaimIds.length)throw new Error(`Atlas claim ${index+1} has no bounded support.`);
    const sources=supportingClaimIds.map(id=>{const claim=available.get(id);if(!claim)throw new Error(`Atlas claim ${index+1} cites unknown claim ID ${id}.`);return claim});
    const combined=sources.map(source=>sourceText(source.data)).join(" ");
    for(const number of numbers(statement))if(!combined.includes(number.toLowerCase()))throw new Error(`Atlas claim ${index+1} contains an unsupported number (${number}).`);
    const unknown=sources.some(source=>/\"kind\":\"(?:unknown|missing)\"/.test(sourceText(source.data)));
    if(unknown&&(kind==="FACT"||kind==="GOVERNED_PHYSICS")&&!/unknown|missing|unavailable|not known/i.test(statement))throw new Error(`Atlas claim ${index+1} converts unknown evidence into fact.`);
    if(/\b(?:caused|causes|because of|led to|resulted in)\b/i.test(statement)&&!sources.some(source=>/causal[_a-z]*\":true/.test(sourceText(source.data))))throw new Error(`Atlas claim ${index+1} asserts unsupported causality.`);
    const conflict=sources.some(source=>/\"relation\":\"(?:contradicts|ambiguous)\"/.test(sourceText(source.data)));
    if(conflict&&(kind==="FACT"||kind==="GOVERNED_PHYSICS")&&!/contradict|ambiguous|mixed|uncertain|contested/i.test(statement))throw new Error(`Atlas claim ${index+1} hides conflicting evidence.`);
    return{kind,statement,supportingClaimIds};
  });
  return{summary,claims,limitations,actionExecuted:false,operationalMutation:false,causalConclusion:false};
}

export function renderAtlasGovernedReasoning(reasoning:AtlasGovernedReasoning){
  const body=reasoning.claims.map(claim=>`- ${claim.statement}`).join("\n");
  const limits=reasoning.limitations.length?`\n\nLimits: ${reasoning.limitations.join(" ")}`:"";
  return`${reasoning.summary}\n\n${body}${limits}\n\nNo action was taken.`;
}
