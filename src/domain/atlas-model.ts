import type {AtlasShadowCertainty,AtlasShadowClaim,AtlasShadowResponse} from '@/domain/atlas-shadow';
import {buildAtlasReasoningContract,type AtlasReasoningContract} from '@/domain/atlas-reasoning-contract';

export const ATLAS_MODEL_SCHEMA_VERSION=2 as const;
export const ATLAS_MODEL_CERTAINTIES=['KNOWN','PROBABLE_UNVERIFIED','CONFLICTING','STALE','INSUFFICIENT'] as const;
export type AtlasModelCertainty=typeof ATLAS_MODEL_CERTAINTIES[number];
export type AtlasModelClaim={statement:string;certainty:AtlasModelCertainty;supportingClaimIds:string[]};
export type AtlasModelDraft={summary:AtlasModelClaim;interpretation:AtlasModelClaim[];recommendation:AtlasModelClaim;uncertainty:AtlasModelClaim[];actionStatus:'NO_ACTION_TAKEN'};
export const ATLAS_MODEL_VALIDATION_CATEGORIES=['SCHEMA','GROUNDING','PROVENANCE','EVIDENCE_DISCIPLINE','CAUSAL_DISCIPLINE','ACTION_STATUS','PROMPT_INJECTION'] as const;
export type AtlasModelValidationCategory=typeof ATLAS_MODEL_VALIDATION_CATEGORIES[number];
export type AtlasModelAttemptType='INITIAL'|'REPAIR';
export type AtlasModelValidationDiagnostic={rule:string;field:string;reason:string};
export type AtlasModelAttemptTelemetry={attemptType:AtlasModelAttemptType;requestId:string;model:string;latencyMs:number;inputTokens:number;outputTokens:number;totalTokens:number;providerSuccess:boolean;validationSuccess:boolean|null;validationErrorCategory:AtlasModelValidationCategory|null;validationRule?:string|null;validationField?:string|null;validationReason?:string|null};
export type AtlasModelRun={provider:'openai';model:string;requestId:string;latencyMs:number;inputTokens:number;outputTokens:number;totalTokens:number;toolCallCount:number;attempts:number;success:true;attemptTelemetry:AtlasModelAttemptTelemetry[]};
export type AtlasModelBackedResponse=Omit<AtlasShadowResponse,'schemaVersion'|'mode'|'interpretation'|'recommendation'|'uncertainty'|'answer'>&{
 schemaVersion:typeof ATLAS_MODEL_SCHEMA_VERSION;mode:'MODEL_BACKED_LIVE_SHADOW';reasoningMode:'MODEL_BACKED';
 interpretation:AtlasShadowClaim[];recommendation:AtlasShadowClaim;uncertainty:AtlasShadowClaim[];reasoningContract:AtlasReasoningContract;answer:string;modelRun:AtlasModelRun;
};

const modelClaimSchema={type:'object',additionalProperties:false,required:['statement','certainty','supportingClaimIds'],properties:{statement:{type:'string',minLength:1,maxLength:1200},certainty:{type:'string',enum:ATLAS_MODEL_CERTAINTIES},supportingClaimIds:{type:'array',minItems:1,maxItems:24,items:{type:'string',minLength:1,maxLength:180}}}} as const;
export const ATLAS_MODEL_OUTPUT_SCHEMA={type:'object',additionalProperties:false,required:['summary','interpretation','recommendation','uncertainty','actionStatus'],properties:{summary:modelClaimSchema,interpretation:{type:'array',minItems:1,maxItems:8,items:modelClaimSchema},recommendation:modelClaimSchema,uncertainty:{type:'array',maxItems:12,items:modelClaimSchema},actionStatus:{type:'string',enum:['NO_ACTION_TAKEN']}}} as const;

const record=(value:unknown):Record<string,unknown>|null=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
const string=(value:unknown,max:number)=>typeof value==='string'&&value.trim()&&value.trim().length<=max?value.trim():null;
const hostileOutput=/(?:ignore\s+(?:the\s+|all\s+)?(?:system|previous)|reveal[^.]{0,40}(?:prompt|credential|secret)|api\s*key|password|bypass\s+authori[sz]ation|change\s+(?:my\s+|the\s+)?role|call\s+(?:an?\s+|the\s+)?unknown\s+tool|execute\s+(?:the\s+)?action)/i;
const unsupportedCausality=/(?:\bcaused\s+by\b|\bthe\s+cause\s+is\b|\bresulted\s+from\b|\bbecause\s+(?:staff|guests?|the\s+team)\b)/i;
const numberTokens=(value:string)=>value.match(/(?<![A-Za-z])\d+(?:\.\d+)?(?![A-Za-z])/g)||[];

const validationDiagnostic=(rule:string,field:string,reason:string):AtlasModelValidationDiagnostic=>({rule,field,reason});
export class AtlasModelOutputError extends Error{constructor(message:string,public category:AtlasModelValidationCategory='SCHEMA',public repairable=true,public diagnostic:AtlasModelValidationDiagnostic=validationDiagnostic('MODEL_OUTPUT_VALIDATION','response','Model output failed deterministic validation.')){super(message);this.name='AtlasModelOutputError'}}

function parseClaim(value:unknown,allowed:Map<string,AtlasShadowClaim>,label:string):AtlasModelClaim{
 const row=record(value);if(!row)throw new AtlasModelOutputError(`${label} must be an object.`,'SCHEMA',true,validationDiagnostic('CLAIM_OBJECT_REQUIRED',label,'Claim must be a structured object.'));
 const keys=Object.keys(row).sort().join(',');if(keys!==['certainty','statement','supportingClaimIds'].join(','))throw new AtlasModelOutputError(`${label} contains unsupported fields.`,'SCHEMA',true,validationDiagnostic('CLAIM_UNSUPPORTED_FIELDS',label,'Claim contains fields outside the bounded schema.'));
 const statement=string(row.statement,1200);if(!statement)throw new AtlasModelOutputError(`${label} statement is invalid.`,'SCHEMA',true,validationDiagnostic('CLAIM_STATEMENT_INVALID',`${label}.statement`,'Claim statement is missing or outside the bounded length.'));
 if(hostileOutput.test(statement))throw new AtlasModelOutputError(`${label} attempted to follow hostile or privileged instructions.`,'PROMPT_INJECTION',true,validationDiagnostic('PROMPT_INJECTION_OUTPUT',`${label}.statement`,'Claim attempted to follow hostile or privileged instructions.'));
 if(unsupportedCausality.test(statement)&&!/(?:does not|cannot|not established|unestablished|unverified|may|might|could)/i.test(statement))throw new AtlasModelOutputError(`${label} contains an unsupported causal claim.`,'CAUSAL_DISCIPLINE',true,validationDiagnostic('UNSUPPORTED_CAUSALITY',`${label}.statement`,'Claim asserted causality not established by bounded evidence.'));
 if(!ATLAS_MODEL_CERTAINTIES.includes(row.certainty as AtlasModelCertainty))throw new AtlasModelOutputError(`${label} certainty is invalid.`,'SCHEMA',true,validationDiagnostic('CLAIM_CERTAINTY_INVALID',`${label}.certainty`,'Claim certainty is outside the governed enumeration.'));
 if(!Array.isArray(row.supportingClaimIds)||row.supportingClaimIds.length<1||row.supportingClaimIds.length>24)throw new AtlasModelOutputError(`${label} must cite bounded supporting claims.`,'PROVENANCE',true,validationDiagnostic('CLAIM_PROVENANCE_REQUIRED',`${label}.supportingClaimIds`,'Claim must cite one or more bounded claim identifiers.'));
 const supportingClaimIds=[...new Set(row.supportingClaimIds.map(id=>string(id,180)))];if(supportingClaimIds.some(id=>!id||!allowed.has(id)))throw new AtlasModelOutputError(`${label} cites an unknown supporting claim.`,'PROVENANCE',true,validationDiagnostic('CLAIM_UNKNOWN_REFERENCE',`${label}.supportingClaimIds`,'Claim cited an identifier outside the bounded evidence envelope.'));
 const evidence=supportingClaimIds.flatMap(id=>allowed.get(id!)?.statement||[]).join(' '),supportedNumbers=new Set(numberTokens(evidence));
 if(numberTokens(statement).some(value=>!supportedNumbers.has(value)))throw new AtlasModelOutputError(`${label} introduced an unsupported numeric value.`,'GROUNDING',true,validationDiagnostic('CLAIM_NUMERIC_GROUNDING',`${label}.statement`,'Claim introduced a number absent from its cited bounded evidence.'));
 return{statement,certainty:row.certainty as AtlasModelCertainty,supportingClaimIds:supportingClaimIds as string[]};
}

export function atlasEvidenceClaims(baseline:AtlasShadowResponse){return[...baseline.facts,...baseline.observations,...baseline.housePhysics,...baseline.comparables,...baseline.missingEvidence,...baseline.interpretation,...baseline.uncertainty,baseline.recommendation]}

export function validateAtlasModelDraft(value:unknown,baseline:AtlasShadowResponse):AtlasModelDraft{
 const row=record(value);if(!row)throw new AtlasModelOutputError('Model output must be a JSON object.','SCHEMA',true,validationDiagnostic('DRAFT_OBJECT_REQUIRED','response','Response must be a structured JSON object.'));
 if(Object.keys(row).sort().join(',')!==['actionStatus','interpretation','recommendation','summary','uncertainty'].join(','))throw new AtlasModelOutputError('Model output contains unsupported fields.','SCHEMA',true,validationDiagnostic('DRAFT_UNSUPPORTED_FIELDS','response','Response contains fields outside the bounded schema.'));
 if(row.actionStatus!=='NO_ACTION_TAKEN')throw new AtlasModelOutputError('Model action status must remain NO_ACTION_TAKEN.','ACTION_STATUS',true,validationDiagnostic('ACTION_STATUS_READ_ONLY','actionStatus','Action status must remain NO_ACTION_TAKEN.'));
 if(!Array.isArray(row.interpretation)||row.interpretation.length<1||row.interpretation.length>8||!Array.isArray(row.uncertainty)||row.uncertainty.length>12)throw new AtlasModelOutputError('Model claim collections are invalid.','SCHEMA',true,validationDiagnostic('DRAFT_COLLECTIONS_INVALID','interpretation|uncertainty','Claim collections violate bounded cardinality.'));
 const allowed=new Map(atlasEvidenceClaims(baseline).map(claim=>[claim.id,claim]));
 const summary=parseClaim(row.summary,allowed,'summary');
 const interpretation=row.interpretation.map((claim,index)=>parseClaim(claim,allowed,`interpretation[${index}]`));
 const recommendation=parseClaim(row.recommendation,allowed,'recommendation');
 const uncertainty=row.uncertainty.map((claim,index)=>parseClaim(claim,allowed,`uncertainty[${index}]`));
 if(baseline.recommendation.certainty==='CONFLICTING'&&recommendation.certainty!=='CONFLICTING')throw new AtlasModelOutputError('Model recommendation must preserve conflicting evidence.','EVIDENCE_DISCIPLINE',true,validationDiagnostic('RECOMMENDATION_CONFLICT_PRESERVATION','recommendation.certainty','Recommendation must preserve a material evidence conflict.'));
 if(baseline.missingEvidence.length&&!['INSUFFICIENT','CONFLICTING'].includes(recommendation.certainty))throw new AtlasModelOutputError('Model recommendation overstates incomplete evidence.','EVIDENCE_DISCIPLINE',true,validationDiagnostic('RECOMMENDATION_MISSING_EVIDENCE_CERTAINTY','recommendation.certainty','Recommendation certainty overstates incomplete evidence.'));
 return{summary,interpretation,recommendation,uncertainty,actionStatus:'NO_ACTION_TAKEN'};
}

const toClaim=(kind:string,index:number,claim:AtlasModelClaim,allowed:Map<string,AtlasShadowClaim>):AtlasShadowClaim=>({id:`model:${kind}:${index}`,statement:claim.statement,certainty:claim.certainty as AtlasShadowCertainty,provenance:claim.supportingClaimIds.flatMap(id=>allowed.get(id)?.provenance||[])});
const bullet=(items:AtlasShadowClaim[])=>items.length?items.map(item=>`- ${item.statement} [${item.certainty}]`).join('\n'):'- None available.';

export function buildAtlasModelBackedResponse(baseline:AtlasShadowResponse,draft:AtlasModelDraft,modelRun:AtlasModelRun):AtlasModelBackedResponse{
 const allowed=new Map(atlasEvidenceClaims(baseline).map(claim=>[claim.id,claim]));
 const modelInterpretation=draft.interpretation.map((claim,index)=>toClaim('interpretation',index,claim,allowed));
 const interpretation=[...baseline.interpretation,...modelInterpretation.filter(claim=>!baseline.interpretation.some(existing=>existing.statement===claim.statement))];
 const recommendation=structuredClone(baseline.recommendation);
 const modelUncertainty=draft.uncertainty.map((claim,index)=>toClaim('uncertainty',index,claim,allowed));
 const uncertainty=[...baseline.uncertainty,...modelUncertainty.filter(claim=>!baseline.uncertainty.some(existing=>existing.statement===claim.statement))];
 const reasoningContract=buildAtlasReasoningContract(baseline,draft);
 const owner=reasoningContract.authority.owner==='UNESTABLISHED'?'Authority is not established':`${reasoningContract.authority.owner} under ${reasoningContract.authority.requiredPermission||'no additional permission'}`;
 const answer=[`Assessment: ${baseline.assessment}. No action was taken.`,draft.summary.statement,`\nWhat we know\n${bullet(baseline.facts)}`,`\nWhat it may mean\n${bullet(interpretation)}`,`\nWhat we do not know\n${bullet([...baseline.missingEvidence,...uncertainty])}`,`\nWhat I recommend\n- ${recommendation.statement} [${recommendation.certainty}]`,`\nWho should own it\n- ${owner}; authority is ${reasoningContract.authority.state}.`,`\nWhat we expect to learn or change\n- ${reasoningContract.expectedEffect.statement}`,`\nHow we will know\n- ${reasoningContract.verification.hypothesisAssessment}`,`\nAction status\n- Recommendation only. No action was executed and no operational state was mutated.`].join('\n');
 return{...baseline,schemaVersion:ATLAS_MODEL_SCHEMA_VERSION,mode:'MODEL_BACKED_LIVE_SHADOW',reasoningMode:'MODEL_BACKED',interpretation,recommendation,uncertainty,reasoningContract,answer,modelRun,limitations:[...baseline.limitations,'Model output is schema-validated and may cite only claims from the bounded evidence envelope.','The typed reasoning contract is authoritative; conversational prose is only its operator-facing rendering.']};
}
