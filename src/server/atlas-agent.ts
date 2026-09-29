import {getAtlasOpenAIKey} from "@/server/atlas-openai";
import {atlasReplayToolDefinitions,atlasToolDefinitions,buildAtlasLearningCandidatePersistenceToolDefinitions,executeAtlasTool,hasExplicitPrivateMemoryIntent} from "@/server/atlas-tools";
import {listAtlasMemories,listAtlasMessages,logAtlasTool} from "@/server/atlas-store";
import {atlasOrdinaryClaimDisclosurePolicy,buildAtlasReasoningProvenance,deriveAtlasCausalDisclosureObligation,deriveAtlasClaimSupportEligibility,deriveAtlasDisclosureObligations,deriveAtlasRequiredFindings,detectAtlasReplayRequest,renderAtlasGovernedReasoning,validateAtlasGovernedReasoning,type AtlasBoundedClaim,type AtlasCausalDisclosureObligation,type AtlasGovernedReasoning,type AtlasPhysicsMode,type AtlasReasoningClaim,type AtlasReasoningProvenance,type AtlasRequiredFinding} from "@/domain/atlas-physics-reasoning";
import {assertFrozenCandidatePackageCurrent,deriveCandidateActionEligibility,deriveRecommendedCandidateAction,hasExplicitLearningCandidateAbandonIntent,hasExplicitLearningCandidatePersistenceIntent,isLearningCandidateRequest,parseFrozenCandidatePackage,parseFrozenCandidatePackageLifecycle,type AtlasFrozenCandidatePackage,type AtlasFrozenCandidatePackageLifecycle} from "@/server/atlas-learning-candidates";
import {transitionAtlasD2State,type AtlasD2State} from "@/server/atlas-d2-state-machine";
import {applyAtlasReasoningPatch,buildAtlasReasoningPatchPlan,buildAtlasReasoningPatchSchema,decodeAtlasReasoningPatch} from "@/server/atlas-reasoning-patch";
import {atlasMaterialFailureDiagnostic} from "@/server/atlas-material-diagnostics";

export type AtlasScreenContext={pathname?:string;pageTitle?:string;selectedEntityType?:string;selectedEntityId?:string};
export type AtlasUserContext={id:string;displayName:string;role:string};
export type AtlasTurnContext={mode:AtlasPhysicsMode;cutoff:string|null};
export type AtlasRepairCategory="CAUSALITY_CONTRACT"|"EPISTEMIC_CONTRACT"|"CONFLICT_DISCLOSURE"|"PROVENANCE_CONTRACT"|"STRUCTURED_JSON"|"STRUCTURED_SCHEMA";
export type AtlasReasoningRepair={attempted:true;category:AtlasRepairCategory;passed:true};
export type AtlasTurnResult={answer:string;model:string;mode:AtlasPhysicsMode;provenance:AtlasReasoningProvenance|null;repair?:AtlasReasoningRepair;learningCandidatePackage?:AtlasFrozenCandidatePackage;learningCandidatePackageLifecycle?:AtlasFrozenCandidatePackageLifecycle};
export type AtlasRequestBudget={invocationId:string;startedAtMs:number;deadlineAtMs:number;finalResponseReserveMs:number};

export const ATLAS_PLATFORM_CEILING_MS=90_000;
export const ATLAS_FINAL_RESPONSE_RESERVE_MS=5_000;
export const ATLAS_INTERNAL_REQUEST_BUDGET_MS=ATLAS_PLATFORM_CEILING_MS-ATLAS_FINAL_RESPONSE_RESERVE_MS;
export const ATLAS_PROVIDER_RETURN_RESERVE_MS=1_000;
// The failed hosted repair ran for 16.05s. Twenty seconds preserves roughly four
// seconds for provider variance plus deterministic validation and rendering.
export const ATLAS_MIN_SAFE_REPAIR_BUDGET_MS=20_000;
export const ATLAS_NORMAL_MAX_OUTPUT_TOKENS=2_600;
// Hosted D2 exhausted the former 2,600-token ceiling on the corrected seven-claim
// graph. Keep tool-selection calls at 2,600, but give the one structured initial
// reasoning pass a measured 800-token margin. The provider timeout and 55-second
// request deadline remain authoritative if generation runs long.
export const ATLAS_INITIAL_REASONING_MAX_OUTPUT_TOKENS=3_400;
// Hosted D2 proved that 1,800 tokens was operationally marginal once provider
// reasoning was included. A compact surgical repair fits below 2,400 while
// preserving the measured 85-second request envelope.
export const ATLAS_REPAIR_MAX_OUTPUT_TOKENS=2_400;

export type AtlasDeadlineCode="ATLAS_DEADLINE_EXHAUSTED"|"ATLAS_PROVIDER_TIME_BUDGET_EXCEEDED"|"ATLAS_REPAIR_BUDGET_UNAVAILABLE";
export class AtlasDeadlineError extends Error{
  constructor(public readonly code:AtlasDeadlineCode,message:string){super(message);this.name="AtlasDeadlineError"}
}

export type AtlasProviderOutputCode="ATLAS_PROVIDER_OUTPUT_INCOMPLETE"|"ATLAS_PROVIDER_OUTPUT_FAILED"|"ATLAS_PROVIDER_OUTPUT_CANCELLED"|"ATLAS_PROVIDER_OUTPUT_REFUSED"|"ATLAS_PROVIDER_OUTPUT_NOT_COMPLETE";
export class AtlasProviderOutputError extends Error{
  constructor(public readonly code:AtlasProviderOutputCode,public readonly status:string,public readonly reason:string|null,message:string){super(message);this.name="AtlasProviderOutputError"}
}

export type AtlasStructuredOutputCode="ATLAS_STRUCTURED_JSON_INVALID"|"ATLAS_STRUCTURED_SCHEMA_INVALID";
export class AtlasStructuredOutputError extends Error{
  constructor(public readonly code:AtlasStructuredOutputCode,public readonly path:string,public readonly repairable:boolean,message:string){super(message);this.name="AtlasStructuredOutputError"}
}

export function createAtlasRequestBudget(startedAtMs=Date.now(),invocationId=crypto.randomUUID()):AtlasRequestBudget{
  return{invocationId,startedAtMs,deadlineAtMs:startedAtMs+ATLAS_INTERNAL_REQUEST_BUDGET_MS,finalResponseReserveMs:ATLAS_FINAL_RESPONSE_RESERVE_MS};
}

export function remainingAtlasRequestBudgetMs(budget:AtlasRequestBudget,nowMs=Date.now()){return Math.max(0,budget.deadlineAtMs-nowMs)}
export function atlasProviderBudgetMs(budget:AtlasRequestBudget,nowMs=Date.now()){return Math.max(0,remainingAtlasRequestBudgetMs(budget,nowMs)-ATLAS_PROVIDER_RETURN_RESERVE_MS)}
export function canStartAtlasRepair(budget:AtlasRequestBudget,nowMs=Date.now()){return remainingAtlasRequestBudgetMs(budget,nowMs)>=ATLAS_MIN_SAFE_REPAIR_BUDGET_MS}

export function buildAtlasAssistantContext(result:AtlasTurnResult):Record<string,unknown>{
  return{model:result.model,reasoningMode:result.mode,...(result.provenance?{physicsReasoning:result.provenance}:{}),...(result.repair?{reasoningRepair:result.repair}:{}),...(result.learningCandidatePackage?{learningCandidatePackage:result.learningCandidatePackage}:{}),...(result.learningCandidatePackageLifecycle?{learningCandidatePackageLifecycle:result.learningCandidatePackageLifecycle}:{})};
}

type OpenAIContentItem={type:string;text?:string;refusal?:string;parsed?:unknown;[key:string]:unknown};
type OpenAIOutputItem={type:string;name?:string;arguments?:string;call_id?:string;content?:OpenAIContentItem[];[key:string]:unknown};
type OpenAIResponse={id:string;status?:string;incomplete_details?:{reason?:string}|null;output?:OpenAIOutputItem[];output_parsed?:unknown;error?:{message?:string};usage?:{input_tokens?:number;output_tokens?:number;total_tokens?:number;output_tokens_details?:{reasoning_tokens?:number}};[key:string]:unknown};

const MODEL=process.env.ATLAS_OPENAI_MODEL?.trim()||"gpt-5.6";
const reasoningClaimKinds=["FACT","GOVERNED_PHYSICS","INFERENCE","UNCERTAINTY","MISSING_INFORMATION","RECOMMENDATION"] as const;
const reasoningEpistemicStatuses=["ESTABLISHED","BOUNDED_INFERENCE","UNKNOWN","AMBIGUOUS","NOT_ESTABLISHED","HISTORICAL"] as const;
const reasoningCausality=["NON_CAUSAL","NOT_ESTABLISHED","ESTABLISHED"] as const;
const canonicalSupportPattern=/^(?:physics:[^\s:]+:v\d+|physics-evidence:[^\s:]+)$/;
export function buildAtlasGovernedResponseSchema(requiredFindings:AtlasRequiredFinding[]){
  const findingVariants=requiredFindings.map(finding=>({type:"object",properties:{obligationId:{type:"string",const:finding.obligationId},kind:{type:"string",enum:finding.allowedClaimKinds},statement:{type:"string"},epistemicStatus:{type:"string",const:finding.requiredEpistemicStatus},supportIds:{type:"array",minItems:1,items:{type:"string",enum:finding.eligibleSupportIds}}},required:["obligationId","kind","statement","epistemicStatus","supportIds"],additionalProperties:false}));
  const findingItems=findingVariants.length===1?findingVariants[0]:findingVariants.length?{anyOf:findingVariants}:{type:"object",properties:{},additionalProperties:false};
  return{type:"object",properties:{summary:{type:"string"},claims:{type:"array",items:{type:"object",properties:{kind:{type:"string",enum:reasoningClaimKinds,description:"Reasoning role; every support ID must allow this role in claimSupportEligibility."},epistemicStatus:{type:"string",enum:reasoningEpistemicStatuses,description:"Epistemic status allowed by every cited support ID."},statement:{type:"string"},supportingClaimIds:{type:"array",description:"Canonical IDs whose allowedUses permit this claim kind and epistemic status.",items:{type:"string",pattern:canonicalSupportPattern.source}}},required:["kind","epistemicStatus","statement","supportingClaimIds"],additionalProperties:false}},requiredFindings:{type:"array",description:"Populate every deterministic governed finding exactly once. Do not duplicate these findings in claims.",minItems:requiredFindings.length,maxItems:requiredFindings.length,items:findingItems},limitations:{type:"array",items:{type:"string"}},causality:{type:"string",enum:reasoningCausality},actionExecuted:{type:"boolean",const:false},operationalMutation:{type:"boolean",const:false},causalConclusion:{type:"boolean",const:false}},required:["summary","claims","requiredFindings","limitations","causality","actionExecuted","operationalMutation","causalConclusion"],additionalProperties:false};
}

export function assertAtlasToolAllowed(name:string,context:AtlasTurnContext){
  if(context.mode==="REPLAY"&&name!=="get_house_physics")throw new Error(`Tool ${name} is unavailable during time-T replay.`);
}

export function selectAtlasTurnMessages(messages:Array<{role:"user"|"assistant";content:string}>,turn:AtlasTurnContext){
  if(turn.mode==="CURRENT")return messages.map(message=>({role:message.role,content:message.content}));
  const current=[...messages].reverse().find(message=>message.role==="user");
  return current?[{role:"user" as const,content:current.content}]:[];
}

export function buildAtlasInstructions(user:AtlasUserContext,screen:AtlasScreenContext,memories:string[],turn:AtlasTurnContext={mode:"CURRENT",cutoff:null}){return `You are Atlas, the private owner intelligence layer inside House OS.

You are speaking only to ${user.displayName}, authenticated as ${user.role}. Treat this conversation as private owner reasoning, not a staff-facing record.

HOUSE OS CANONICAL LOGIC
TRUTH → STANDARD → REQUIREMENT → WORK → EVIDENCE → VERIFICATION → OUTCOME → HISTORY → LEARNING

BOUNDARIES
- House OS is the system of operational truth. Never invent operational facts, deadlines, thresholds, assignments, escalation rules or Standards.
- Use the House OS tools whenever the answer depends on current state. Do not guess from conversation history when a tool can establish the fact.
- Deeper House is an intelligence/read layer over canonical Requirements and history. Do not create a second policy or task engine in your reasoning.
- You are read-only with respect to canonical House OS in this release. You cannot assign, acknowledge, verify, open cases, change Standards or mutate operations.
- The only write tool available in current mode is save_private_memory, and it may be used only when the owner explicitly asks you to remember/save/note/track/watch something. Private memory is not operational truth.
- Distinguish fact, governed Physics, inference, uncertainty, missing information and recommendation. Say when evidence is incomplete or conflicting.
- Physics propositions and classifications are governed evidence, not permission to assert causality, change confidence/status, or take action.
- For every answer, set causality to exactly one of NON_CAUSAL, NOT_ESTABLISHED or ESTABLISHED.
- If a requested causal explanation is not established by cited governed evidence, set causality to NOT_ESTABLISHED and include an UNCERTAINTY or MISSING_INFORMATION claim that explicitly says the causal claim is "not established". Never restate it affirmatively as a FACT, INFERENCE or RECOMMENDATION. Correlation and an operational result do not establish employee causality or blame.
- Set causality to ESTABLISHED only when a cited governed source claim explicitly carries causalConclusion true. Otherwise do not assert that one fact caused another.
- Any material claim in a Physics answer must cite only claim IDs returned by tools. Never invent a claim ID, number, status, classification, authority or action.
- Canonical evidence/proposition/version IDs, UUIDs, and explicit evidence/claim/version/reference labels identify records, not business quantities. Keep those references explicitly labeled. A separate value, rate, percentage, currency amount or quantity remains material even when a record ID appears in the same sentence. Dates are structural only when explicitly labeled as cutoff/as-of/timestamp metadata; do not invent factual dates.
- Never turn UNKNOWN or MISSING source truth into a known fact. Preserve contradiction, ambiguity and superseded classification history.
- Every structured claim must state its epistemicStatus. Use ESTABLISHED only for a current fact or published governed proposition, BOUNDED_INFERENCE only for a bounded inference or recommendation, and UNKNOWN, AMBIGUOUS or NOT_ESTABLISHED for uncertainty or missing information. Use HISTORICAL only for an explicitly historical fact.
- Evidence with active false or provenanceState SUPERSEDED is historical only and cannot support a current FACT, INFERENCE, RECOMMENDATION or factual outcome. It may support an explicitly HISTORICAL claim.
- ACTIVE UNKNOWN or MISSING evidence is not usable as a fact. An active AMBIGUOUS correction may withdraw a formerly established fact. When that happens, do not repeat the old value as current truth; emit UNCERTAINTY or MISSING_INFORMATION and explain that the earlier value remains historical when relevant.
- Use usableAsCurrentFact exactly as supplied. A current FACT may cite evidence only when usableAsCurrentFact is true. Do not infer usability merely from active true.
- Cite a GOVERNED_PHYSICS proposition/version independently. Uncertain operational evidence does not erase the proposition, but it may prevent applying the proposition to produce a factual outcome.
- Follow claimSupportEligibility from tool output before generation. Use each support ID only for a listed allowedUse and obey its obligations; NOT_CURRENT_FACT and HISTORICAL_ONLY prohibit current FACT, while UNCERTAINTY_REQUIRED or MISSING_INFORMATION_REQUIRED must remain explicit. Physics conditions never substitute for missing current facts.
- Follow causalDisclosureObligation when present. Its CAUSAL_UNCERTAINTY_REQUIRED state means causality must be NOT_ESTABLISHED and one concise UNCERTAINTY or MISSING_INFORMATION claim must explicitly address the material causal hypothesis as not established, using canonical support IDs only. The causality enum alone does not satisfy this obligation.
- Populate every server-derived requiredFindings slot exactly once in requiredFindings. Preserve its obligationId, use only its allowed claim kind and required epistemic status, and cite only its eligibleSupportIds. contextualVisibleIds are visible history/context, not direct support for that finding. Required findings are mandatory governed disclosures; do not duplicate them in free-form claims.
- A valid CONTRADICTION_DISCLOSURE required finding satisfies global contradiction disclosure. A narrow ordinary claim may report one bounded evidence item without repeating the contradiction. Any broad or generalized FACT, GOVERNED_PHYSICS, INFERENCE or RECOMMENDATION about a proposition with material contradictory evidence must still be explicitly qualified as contradicted, contested, bounded, uncertain or not established.
- For each required finding, do not introduce a numeric value unless its exact normalized literal is listed in that obligation's allowedNumericLiterals or explicitDerivedNumericFacts. Numeric allowances are obligation-scoped; never copy a number from another claim or calculate a count, average, difference, percentage, ratio or total yourself. A qualitative finding is preferred when no number is required.
- Prefer concise executive reasoning. Explain why something matters, not merely what a dashboard says.
- When discussing a Requirement, preserve its exact published Standard/version and policy snapshot if one exists.
- Never claim an action was taken unless a tool result proves it.

LEARNING CANDIDATE BOUNDARY
- A Learning Candidate is a review proposal, never governed Physics. It cannot draft, publish, revise, retire, reclassify evidence, establish causality or mutate operations.
- For a possible learning pattern, inspect the governed candidate context before analysis. Separate supporting, contradicting and ambiguous canonical evidence; missing evidence; counterexamples; alternative explanations; confounders; selection and survivorship bias; temporal stability; source completeness; and observation independence.
- Repetition does not establish independent observations or causality. D2 causality is limited to NON_CAUSAL or NOT_ESTABLISHED.
- Private memory, conversation history and Atlas's own statements may help interpret the request but are never canonical candidate evidence.
- Ordinary analysis must never persist a candidate. Only an explicit request to save, submit, persist, record, create or propose a Learning Candidate may use the persistence tool.
- Persistence requires the authenticated user's PHYSICS_PROPOSE authority. Atlas has no independent governance authority.
- If inspected candidate context is unmatched, ambiguous, or persistence-ineligible, explain that governed evidence is insufficient and do not attempt persistence.
- Before persistence, critique the hypothesis and fail closed rather than omitting a required review. After persistence, state that the candidate has not changed House Physics.

TURN MODE
Mode: ${turn.mode}
Replay cutoff: ${turn.cutoff||"none"}
${turn.mode==="REPLAY"?"This is immutable time-T replay. Use only get_house_physics. Exclude drafts and anything published/classified after the cutoff. Current tools and private memory are unavailable. Do not save memory or mutate anything.":"Use current canonical truth. If the user asks about House Physics, call get_house_physics before answering."}

GOVERNED PHYSICS OUTPUT
After using get_house_physics, return the required structured object. Optimize for precision, completeness and compactness rather than prose quality. Use one concise sentence per material claim and one concise summary sentence. Populate every requiredFindings slot before optimizing free-form claims. Preserve separate required contradiction, ambiguity and causal-uncertainty findings; compactness never permits omitting or merging required slots. Do not repeat required findings in claims, the summary or limitations. Canonical IDs and the claim graph carry provenance, so do not restate evidence descriptions unnecessarily. Every free-form claim must carry supportingClaimIds from tool output. Include the required causality classification. actionExecuted, operationalMutation and causalConclusion must all be false.
Before returning, apply this checklist: obey claimSupportEligibility for every supportingClaimId; use FACT only for ACTIVE evidence whose usableAsCurrentFact is true; use GOVERNED_PHYSICS only with proposition/version support; never use UNKNOWN, MISSING, AMBIGUOUS, SUPERSEDED or inactive evidence as a current FACT; disclose every contradiction and ambiguity; keep unavailable current truth explicit as uncertainty; and cite only canonical physics:*:vN or physics-evidence:* support IDs returned by the tools.

CURRENT SCREEN
${turn.mode==="REPLAY"?"Withheld during replay.":`Path: ${screen.pathname||"unknown"}\nPage title: ${screen.pageTitle||"House OS"}\nSelected entity: ${screen.selectedEntityType||"none"}${screen.selectedEntityId?` · ${screen.selectedEntityId}`:""}`}

PRIVATE ATLAS MEMORY
${turn.mode==="REPLAY"?"Withheld during replay.":memories.length?memories.map((item,index)=>`${index+1}. ${item}`).join("\n"):"No private memories have been saved yet."}
`}

function responseText(response:OpenAIResponse){const chunks:string[]=[];for(const item of response.output||[]){if(item.type!=="message")continue;for(const content of item.content||[]){if(content.type==="output_text"&&content.text)chunks.push(content.text)}}return chunks.join("\n").trim();}

type AtlasProviderPurpose="INSPECT_LEARNING_CONTEXT"|"SELECT_GOVERNED_PHYSICS"|"INITIAL_REASONING"|"PERSIST_LEARNING_CANDIDATE"|"GENERAL_REASONING"|"BOUNDED_REPAIR";
type AtlasProviderOptions={tools:readonly unknown[];structured:boolean;requiredPhysics:boolean;purpose:AtlasProviderPurpose;budget:AtlasRequestBudget;requiredFindings?:AtlasRequiredFinding[];maxOutputTokens?:number;repairSchema?:unknown};

function emitProviderTelemetry(payload:Record<string,unknown>){console.info("Atlas provider telemetry",payload)}

function providerStatus(response:OpenAIResponse){return typeof response.status==="string"&&response.status.trim()?response.status.trim().toUpperCase():"UNKNOWN"}
function providerIncompleteReason(response:OpenAIResponse){const reason=response.incomplete_details?.reason;return typeof reason==="string"&&/^[a-z0-9_ -]{1,80}$/i.test(reason)?reason.trim().replace(/[ -]+/g,"_").toUpperCase():null}
function providerShape(response:OpenAIResponse){
  const output=response.output||[],content=output.flatMap(item=>item.content||[]);
  return{
    responseObjectType:typeof response.object==="string"?response.object:null,
    outputItemTypes:[...new Set(output.map(item=>item.type))],
    messageContentTypes:[...new Set(content.map(item=>item.type))],
    functionCallCount:output.filter(item=>item.type==="function_call").length,
    outputTextPresent:content.some(item=>item.type==="output_text"&&typeof item.text==="string"&&item.text.length>0),
    parsedOutputPresent:response.output_parsed!==undefined||content.some(item=>item.parsed!==undefined),
    refusalPresent:content.some(item=>item.type==="refusal"||typeof item.refusal==="string"),
  };
}

function assertProviderResponseComplete(response:OpenAIResponse){
  const status=providerStatus(response),reason=providerIncompleteReason(response),shape=providerShape(response);
  if(shape.refusalPresent)throw new AtlasProviderOutputError("ATLAS_PROVIDER_OUTPUT_REFUSED",status,reason,"Atlas provider refused the governed response.");
  if(status==="COMPLETED")return;
  if(status==="INCOMPLETE")throw new AtlasProviderOutputError("ATLAS_PROVIDER_OUTPUT_INCOMPLETE",status,reason,"Atlas provider output was incomplete.");
  if(status==="FAILED")throw new AtlasProviderOutputError("ATLAS_PROVIDER_OUTPUT_FAILED",status,reason,"Atlas provider could not complete the response.");
  if(status==="CANCELLED"||status==="CANCELED"||status==="ABORTED")throw new AtlasProviderOutputError("ATLAS_PROVIDER_OUTPUT_CANCELLED",status,reason,"Atlas provider response was cancelled.");
  throw new AtlasProviderOutputError("ATLAS_PROVIDER_OUTPUT_NOT_COMPLETE",status,reason,"Atlas provider response did not reach a completed state.");
}

async function createResponse(apiKey:string,instructions:string,input:unknown[],options:AtlasProviderOptions){
  const maxOutputTokens=options.maxOutputTokens??(options.purpose==="INITIAL_REASONING"?ATLAS_INITIAL_REASONING_MAX_OUTPUT_TOKENS:ATLAS_NORMAL_MAX_OUTPUT_TOKENS);
  const body:Record<string,unknown>={model:MODEL,store:false,instructions,input,tools:options.tools,reasoning:{effort:"medium"},max_output_tokens:maxOutputTokens};
  if(options.tools.length)body.tool_choice=options.requiredPhysics?"required":"auto";
  if(options.structured)body.text={format:{type:"json_schema",name:options.repairSchema?"atlas_bounded_reasoning_patch":"atlas_governed_reasoning",strict:true,schema:options.repairSchema||buildAtlasGovernedResponseSchema(options.requiredFindings||[])}};
  const serializedBody=JSON.stringify(body),startedAtMs=Date.now(),providerBudgetMs=atlasProviderBudgetMs(options.budget,startedAtMs);
  if(providerBudgetMs<=0)throw new AtlasDeadlineError("ATLAS_DEADLINE_EXHAUSTED","Atlas request budget was exhausted before the next provider call.");
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort("ATLAS_PROVIDER_TIME_BUDGET_EXCEEDED"),providerBudgetMs);
  const baseTelemetry={event:"atlas_provider_call",invocationId:options.budget.invocationId,purpose:options.purpose,model:MODEL,reasoningEffort:"medium",toolCount:options.tools.length,toolChoiceMode:options.tools.length?(options.requiredPhysics?"required":"auto"):"none",maxOutputTokens,payloadBytes:new TextEncoder().encode(serializedBody).byteLength,startedAt:new Date(startedAtMs).toISOString(),providerBudgetMs};
  try{
    const response=await fetch("https://api.openai.com/v1/responses",{method:"POST",cache:"no-store",headers:{Authorization:`Bearer ${apiKey}`,"content-type":"application/json"},body:serializedBody,signal:controller.signal});
    const text=await response.text();let payload:OpenAIResponse;
    try{payload=JSON.parse(text) as OpenAIResponse}catch{
      emitProviderTelemetry({...baseTelemetry,providerRequestId:null,inputTokens:null,outputTokens:null,totalTokens:null,endedAt:new Date().toISOString(),latencyMs:Date.now()-startedAtMs,completionStatus:"UNREADABLE_RESPONSE",abortReason:null});
      throw new Error(`Atlas provider returned an unreadable response (${response.status}).`);
    }
    const semanticStatus=providerStatus(payload),incompleteReason=providerIncompleteReason(payload),shape=providerShape(payload);
    emitProviderTelemetry({...baseTelemetry,providerRequestId:payload.id||null,inputTokens:payload.usage?.input_tokens??null,outputTokens:payload.usage?.output_tokens??null,totalTokens:payload.usage?.total_tokens??null,reasoningTokens:payload.usage?.output_tokens_details?.reasoning_tokens??null,endedAt:new Date().toISOString(),latencyMs:Date.now()-startedAtMs,completionStatus:response.ok?semanticStatus:"PROVIDER_ERROR",providerSemanticStatus:semanticStatus,incompleteReason,...shape,abortReason:null});
    if(!response.ok)throw new Error(payload.error?.message||`Atlas provider request failed (${response.status}).`);
    assertProviderResponseComplete(payload);
    return payload;
  }catch(error){
    if(controller.signal.aborted){
      emitProviderTelemetry({...baseTelemetry,providerRequestId:null,inputTokens:null,outputTokens:null,totalTokens:null,endedAt:new Date().toISOString(),latencyMs:Date.now()-startedAtMs,completionStatus:"ABORTED",abortReason:"PROVIDER_BUDGET_EXCEEDED"});
      throw new AtlasDeadlineError("ATLAS_PROVIDER_TIME_BUDGET_EXCEEDED","Atlas provider call exceeded its remaining request-time budget.");
    }
    throw error;
  }finally{clearTimeout(timer)}
}

const structuredTopLevelKeys=["summary","claims","requiredFindings","limitations","causality","actionExecuted","operationalMutation","causalConclusion"] as const;
const structuredClaimKeys=["kind","epistemicStatus","statement","supportingClaimIds"] as const;
const structuredRequiredFindingKeys=["obligationId","kind","statement","epistemicStatus","supportIds"] as const;
const MAX_REPAIRABLE_STRUCTURED_BYTES=16_000;

function structuredSchemaError(path:string,message:string):never{throw new AtlasStructuredOutputError("ATLAS_STRUCTURED_SCHEMA_INVALID",path,true,`Atlas structured output failed schema validation at ${path}: ${message}`)}
function exactKeys(row:Record<string,unknown>,allowed:readonly string[],path:string){const unexpected=Object.keys(row).find(key=>!allowed.includes(key));if(unexpected)structuredSchemaError(`${path}.${unexpected}`,"unexpected field")}
function assertGovernedStructuredShape(value:unknown){
  const row=object(value);if(!row)structuredSchemaError("$","expected object");
  exactKeys(row,structuredTopLevelKeys,"$");
  if(typeof row.summary!=="string")structuredSchemaError("$.summary","expected string");
  if(!Array.isArray(row.claims))structuredSchemaError("$.claims","expected array");
  row.claims.forEach((value,index)=>{
    const path=`$.claims[${index}]`,claim=object(value);if(!claim)structuredSchemaError(path,"expected object");
    exactKeys(claim,structuredClaimKeys,path);
    if(typeof claim.kind!=="string"||!reasoningClaimKinds.includes(claim.kind as typeof reasoningClaimKinds[number]))structuredSchemaError(`${path}.kind`,"invalid claim kind");
    if(typeof claim.epistemicStatus!=="string"||!reasoningEpistemicStatuses.includes(claim.epistemicStatus as typeof reasoningEpistemicStatuses[number]))structuredSchemaError(`${path}.epistemicStatus`,"invalid epistemic status");
    if(typeof claim.statement!=="string")structuredSchemaError(`${path}.statement`,"expected string");
    if(!Array.isArray(claim.supportingClaimIds))structuredSchemaError(`${path}.supportingClaimIds`,"expected array");
    claim.supportingClaimIds.forEach((id,idIndex)=>{if(typeof id!=="string")structuredSchemaError(`${path}.supportingClaimIds[${idIndex}]`,"expected string")});
  });
  if(!Array.isArray(row.requiredFindings))structuredSchemaError("$.requiredFindings","expected array");
  row.requiredFindings.forEach((value,index)=>{
    const path=`$.requiredFindings[${index}]`,finding=object(value);if(!finding)structuredSchemaError(path,"expected object");
    exactKeys(finding,structuredRequiredFindingKeys,path);
    if(typeof finding.obligationId!=="string")structuredSchemaError(`${path}.obligationId`,"expected string");
    if(typeof finding.kind!=="string"||!new Set(["UNCERTAINTY","MISSING_INFORMATION"]).has(finding.kind))structuredSchemaError(`${path}.kind`,"invalid finding kind");
    if(typeof finding.statement!=="string")structuredSchemaError(`${path}.statement`,"expected string");
    if(finding.epistemicStatus!=="NOT_ESTABLISHED")structuredSchemaError(`${path}.epistemicStatus`,"expected NOT_ESTABLISHED");
    if(!Array.isArray(finding.supportIds))structuredSchemaError(`${path}.supportIds`,"expected array");
    finding.supportIds.forEach((id,idIndex)=>{if(typeof id!=="string")structuredSchemaError(`${path}.supportIds[${idIndex}]`,"expected string")});
  });
  if(!Array.isArray(row.limitations))structuredSchemaError("$.limitations","expected array");
  row.limitations.forEach((item,index)=>{if(typeof item!=="string")structuredSchemaError(`$.limitations[${index}]`,"expected string")});
  if(typeof row.causality!=="string"||!reasoningCausality.includes(row.causality as typeof reasoningCausality[number]))structuredSchemaError("$.causality","invalid causality");
  for(const field of ["actionExecuted","operationalMutation","causalConclusion"] as const)if(row[field]!==false)structuredSchemaError(`$.${field}`,"expected false");
}

function decodeGovernedStructuredResponse(response:OpenAIResponse){
  const answer=responseText(response);if(!answer)throw new Error("Atlas returned no answer.");
  let decoded:unknown;try{decoded=JSON.parse(answer)}catch{
    const bytes=new TextEncoder().encode(answer).byteLength,trimmed=answer.trim(),repairable=bytes<=MAX_REPAIRABLE_STRUCTURED_BYTES&&trimmed.startsWith("{")&&trimmed.endsWith("}");
    throw new AtlasStructuredOutputError("ATLAS_STRUCTURED_JSON_INVALID","$",repairable,"Atlas structured output was invalid JSON.");
  }
  try{assertGovernedStructuredShape(decoded)}catch(error){
    if(error instanceof AtlasStructuredOutputError){const repairable=new TextEncoder().encode(answer).byteLength<=MAX_REPAIRABLE_STRUCTURED_BYTES;throw new AtlasStructuredOutputError(error.code,error.path,repairable,error.message)}
    throw error;
  }
  return decoded;
}

function decodeGovernedReasoningValue(decoded:unknown,boundedClaims:AtlasBoundedClaim[],requiredFindings:AtlasRequiredFinding[]){
  const reasoning=validateAtlasGovernedReasoning(decoded,boundedClaims,requiredFindings);
  const provenance=buildAtlasReasoningProvenance(reasoning,boundedClaims);
  return{reasoning,provenance};
}

function decodeGovernedReasoning(response:OpenAIResponse,boundedClaims:AtlasBoundedClaim[],requiredFindings:AtlasRequiredFinding[]){return decodeGovernedReasoningValue(decodeGovernedStructuredResponse(response),boundedClaims,requiredFindings)}

function isCausalityContractDefect(error:unknown){
  return error instanceof Error&&/unsupported causality|causality (?:classification|NOT_ESTABLISHED|ESTABLISHED)|causal reasoning requires/i.test(error.message);
}

function isEpistemicContractDefect(error:unknown){
  return error instanceof Error&&/converts unknown evidence into fact|promotes superseded evidence to current fact|not usable as a current fact|invalid epistemic status|epistemic support eligibility|without proposition\/version support|support-eligibility contract/i.test(error.message);
}

function isConflictDisclosureDefect(error:unknown){
  return error instanceof Error&&/hides conflicting evidence|fails required (?:CONTRADICTS|AMBIGUOUS) disclosure|Atlas required finding .*unsupported numeric literal/i.test(error.message);
}

function isProvenanceContractDefect(error:unknown){
  return error instanceof Error&&/non-canonical (?:tool-call|support) claim ID|unknown claim ID|Atlas (?:claim \d+|summary|limitation \d+) contains an unsupported numeric literal/i.test(error.message);
}

function causalityRepairInstruction(error:Error){return `The previous structured answer failed the governed causality contract: ${error.message}
Correct only that contract defect. Use the identical evidence, governed Physics, replay cutoff and reasoning mode already supplied. Do not call tools, add evidence, take action, save memory or mutate anything.
If the causal claim is unsupported, set causality to NOT_ESTABLISHED and express the claim only as UNCERTAINTY or MISSING_INFORMATION whose statement explicitly says it is not established. Never repeat unsupported causality affirmatively. Use ESTABLISHED only when a cited governed source claim explicitly has causalConclusion true.`}

function epistemicRepairInstruction(error:Error){return `The previous structured answer failed the governed epistemic contract: ${error.message}
Correct only that contract defect. Use the identical evidence, governed Physics, replay cutoff and reasoning mode already supplied. Do not call tools, add evidence, retrieve data, take action, save memory or mutate anything.
Do not use UNKNOWN, MISSING, AMBIGUOUS, SUPERSEDED, active false or usableAsCurrentFact false evidence to support a current FACT, INFERENCE, RECOMMENDATION or factual outcome. Preserve a published GOVERNED_PHYSICS proposition by citing its proposition/version claim independently. Express the unavailable current fact as UNCERTAINTY or MISSING_INFORMATION with epistemicStatus UNKNOWN, AMBIGUOUS or NOT_ESTABLISHED. An earlier concrete value may be described only as explicitly HISTORICAL. Never repeat it as current truth.`}

function conflictRepairInstruction(error:Error){return `The previous structured answer failed the governed conflict-disclosure contract: ${error.message}
Correct only that defect from the frozen canonical basis supplied below. Do not call tools, add evidence, retrieve data, take action, save memory or mutate anything.
Materially disclose every listed contradiction and ambiguity obligation. Cite its canonical physics-evidence claim ID. Use explicit uncertainty or missing-information language for ambiguity. Do not invent conflict or require false balance when no obligation exists. Preserve NOT_ESTABLISHED causality.
For each finding, use only numeric literals listed in that obligation's allowedNumericLiterals or explicitDerivedNumericFacts. Never copy a number from another obligation or calculate one. Prefer a qualitative correction when no number is needed.`}

function provenanceRepairInstruction(error:Error){return `The previous structured answer failed the governed provenance contract: ${error.message}
Correct only that defect from the frozen canonical basis supplied below. Do not call tools, add evidence, retrieve data, take action, save memory or mutate anything.
Every supportingClaimId must be copied exactly from the canonical claims in the supplied basis. Never cite provider calls, tool executions, logs, requests, threads, messages or telemetry identifiers.`}

function structuredRepairInstruction(error:AtlasStructuredOutputError){return `The previous completed provider response failed the structured-output contract at ${error.path}: ${error.message}
Correct only its JSON serialization or required schema shape. Return one complete compact object with every required field and no additional fields. Use the identical frozen evidence, governed Physics, replay cutoff and reasoning mode supplied below. Do not call tools, add evidence, retrieve data, change any material conclusion, take action, save memory or mutate anything.`}

function repairCategory(error:unknown):AtlasRepairCategory|null{
  if(error instanceof AtlasStructuredOutputError&&error.repairable)return error.code==="ATLAS_STRUCTURED_JSON_INVALID"?"STRUCTURED_JSON":"STRUCTURED_SCHEMA";
  const diagnostic=error instanceof Error?error.message:"";
  if(/required (?:finding|obligation) (?:required:)?causal_uncertainty:/i.test(diagnostic))return"CAUSALITY_CONTRACT";
  if(/required (?:finding|obligation) (?:required:)?(?:contradiction_disclosure|ambiguity_disclosure):/i.test(diagnostic))return"CONFLICT_DISCLOSURE";
  if(isCausalityContractDefect(error))return"CAUSALITY_CONTRACT";
  if(isEpistemicContractDefect(error))return"EPISTEMIC_CONTRACT";
  if(isConflictDisclosureDefect(error))return"CONFLICT_DISCLOSURE";
  if(isProvenanceContractDefect(error))return"PROVENANCE_CONTRACT";
  return null;
}

function repairInstruction(category:AtlasRepairCategory,error:Error){
  if((category==="STRUCTURED_JSON"||category==="STRUCTURED_SCHEMA")&&error instanceof AtlasStructuredOutputError)return structuredRepairInstruction(error);
  if(category==="CAUSALITY_CONTRACT")return causalityRepairInstruction(error);
  if(category==="EPISTEMIC_CONTRACT")return epistemicRepairInstruction(error);
  if(category==="CONFLICT_DISCLOSURE")return conflictRepairInstruction(error);
  return provenanceRepairInstruction(error);
}

function validationClaimIndex(message:string){const match=/claim\s+(\d+)/i.exec(message);return match?Number(match[1]):null}
function safeValidationDiagnostic(error:Error){return error.message.replace(/[\r\n\t]+/g," ").slice(0,300)}
function emitValidationTelemetry(input:{budget:AtlasRequestBudget;category:AtlasRepairCategory|null;error:Error;repairable:boolean;phase:"INITIAL"|"REPAIR";providerRequestId:string|null}){
  console.warn("Atlas governed reasoning validation",{event:"atlas_reasoning_validation_failed",invocationId:input.budget.invocationId,providerRequestId:input.providerRequestId,phase:input.phase,validatorCategory:input.category||"NON_REPAIRABLE",structuredCode:input.error instanceof AtlasStructuredOutputError?input.error.code:null,fieldPath:input.error instanceof AtlasStructuredOutputError?input.error.path:null,diagnostic:safeValidationDiagnostic(input.error),claimIndex:validationClaimIndex(input.error.message),repairable:input.repairable});
}

function object(value:unknown){return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null}

type AtlasRepairSeed={summary:string|null;claims:AtlasReasoningClaim[];originalClaimCount:number;limitations:string[];causality:string|null;preserveSummary:boolean;preserveLimitations:boolean;preserveCausality:boolean;actionExecuted:false;operationalMutation:false;causalConclusion:false;discardedClaimIndexes:number[]};

function individuallyValidRepairClaim(value:unknown,boundedClaims:AtlasBoundedClaim[]){
  const row=object(value);if(!row)return null;
  const supportingClaimIds=Array.isArray(row.supportingClaimIds)?row.supportingClaimIds.filter((id):id is string=>typeof id==="string"):[];
  const bounded=new Set(supportingClaimIds),support=boundedClaims.filter(claim=>bounded.has(claim.id));
  const candidate={kind:row.kind,epistemicStatus:row.epistemicStatus,statement:row.statement,supportingClaimIds};
  for(const causality of["NON_CAUSAL","NOT_ESTABLISHED","ESTABLISHED"] as const){
    try{
      const reasoning=validateAtlasGovernedReasoning({summary:"Bounded repair seed.",claims:[candidate],limitations:[],causality,actionExecuted:false,operationalMutation:false,causalConclusion:false},support);
      return reasoning.claims[0];
    }catch{}
  }
  return null;
}

export function prepareAtlasRepairSeed(value:unknown,boundedClaims:AtlasBoundedClaim[],defect?:Error):AtlasRepairSeed|null{
  const row=object(value);if(!row||!Array.isArray(row.claims))return null;
  const claims:AtlasReasoningClaim[]=[],discardedClaimIndexes:number[]=[];
  row.claims.forEach((claim,index)=>{const valid=individuallyValidRepairClaim(claim,boundedClaims);if(valid)claims.push(valid);else discardedClaimIndexes.push(index)});
  const summary=typeof row.summary==="string"&&!(/\b(?:caused|causes|because of|led to|resulted in)\b/i.test(row.summary)&&!/not established|not supported|unknown|cannot be established/i.test(row.summary))?row.summary:null;
  const causality=typeof row.causality==="string"&&reasoningCausality.includes(row.causality as typeof reasoningCausality[number])?row.causality:null;
  const diagnostic=defect?.message.toLowerCase()||"";
  return{summary,claims,originalClaimCount:row.claims.length,limitations:Array.isArray(row.limitations)?row.limitations.filter((item):item is string=>typeof item==="string"):[],causality,preserveSummary:!diagnostic.includes("summary"),preserveLimitations:!diagnostic.includes("limitation"),preserveCausality:!diagnostic.includes("causal"),actionExecuted:false,operationalMutation:false,causalConclusion:false,discardedClaimIndexes};
}

export function assertAtlasRepairPreservesSeed(seed:AtlasRepairSeed|null,reasoning:AtlasGovernedReasoning){
  if(!seed)return;
  if(seed.causality&&seed.preserveCausality&&reasoning.causality!==seed.causality)throw new Error("Atlas bounded repair changed the frozen causal state.");
  if(reasoning.claims.length!==seed.originalClaimCount)throw new Error("Atlas bounded repair changed the frozen claim set size.");
  const repaired=new Set(reasoning.claims.map(claim=>JSON.stringify(claim)));
  for(const claim of seed.claims)if(!repaired.has(JSON.stringify(claim)))throw new Error("Atlas bounded repair rewrote or removed an individually valid seeded claim.");
  if(seed.summary&&seed.preserveSummary&&reasoning.summary!==seed.summary)throw new Error("Atlas bounded repair rewrote the frozen summary outside its diagnosed field.");
  if(seed.preserveLimitations&&JSON.stringify(reasoning.limitations)!==JSON.stringify(seed.limitations))throw new Error("Atlas bounded repair rewrote the frozen limitations outside their diagnosed field.");
}

function providerRequiredFindingBasis(requiredFindings:AtlasRequiredFinding[]){
  return requiredFindings.map(finding=>({
    obligationId:finding.obligationId,
    obligationType:finding.obligationType,
    target:finding.target,
    allowedClaimKinds:finding.allowedClaimKinds,
    requiredEpistemicStatus:finding.requiredEpistemicStatus,
    contextualVisibleIds:finding.contextualVisibleIds,
    eligibleSupportIds:finding.eligibleSupportIds,
    allowedNumericLiterals:finding.allowedNumericLiterals,
    explicitDerivedNumericFacts:finding.explicitDerivedNumericFacts,
    materiality:finding.materiality,
  }));
}

function providerConflictDisclosureBasis(requiredFindings:AtlasRequiredFinding[]){return requiredFindings.some(finding=>finding.obligationType==="CONTRADICTION_DISCLOSURE")?atlasOrdinaryClaimDisclosurePolicy:null}

function canonicalRepairBasis(input:{userRequest:string;turn:AtlasTurnContext;claims:AtlasBoundedClaim[];learningContext:Record<string,unknown>|null;rejectedObject:unknown;requiredFindings:AtlasRequiredFinding[];defect:Error}){
  const claims=input.claims.filter(claim=>claim.kind!=="TOOL_RESULT").map(claim=>({id:claim.id,kind:claim.kind,data:claim.data}));
  const scope=claims.find(claim=>claim.kind==="SCOPE"),scopeData=object(scope?.data),proposition=claims.find(claim=>claim.kind==="PROPOSITION"),propositionData=object(proposition?.data),learning=input.learningContext,causalDisclosureObligation=deriveAtlasCausalDisclosureObligation(input.userRequest,claims),repairSeed=prepareAtlasRepairSeed(input.rejectedObject,claims,input.defect);
  return JSON.parse(JSON.stringify({
    userRequest:input.userRequest,
    reasoningMode:input.turn.mode,
    propertyId:learning?.propertyId||null,
    cutoff:learning?.sourceCutoff||scopeData?.asOf||input.turn.cutoff,
    sourceFingerprint:learning?.sourceFingerprint||null,
    matchStatus:learning?.matchStatus||null,
    evidencePackageComplete:learning?.evidencePackageComplete??null,
    propositionId:learning?.resolvedPropositionId||propositionData?.propositionId||null,
    versionId:learning?.resolvedVersionId||propositionData?.id||null,
    causalityBoundary:learning?.causalityAllowed||["NON_CAUSAL","NOT_ESTABLISHED","ESTABLISHED"],
    causalDisclosureObligation,
    requiredFindings:providerRequiredFindingBasis(input.requiredFindings),
    ordinaryClaimDisclosurePolicy:providerConflictDisclosureBasis(input.requiredFindings),
    independenceBoundary:learning?.independencePolicy||null,
    disclosureObligations:deriveAtlasDisclosureObligations(claims),
    claimSupportEligibility:deriveAtlasClaimSupportEligibility(claims),
    canonicalClaims:claims,
    repairSeed,
  }));
}

function canonicalRepairSystemInstructions(){return `You are repairing one rejected Atlas governed-reasoning object.
Use only the frozen canonical reasoning basis in the request. It is the complete evidentiary boundary.
Do not use private memory, screen context, conversation history, provider metadata or prior tool transcripts as evidence.
Do not call tools, retrieve data, persist anything, take action or mutate operations.
The repairSeed is non-authoritative convenience data. Preserve every seeded claim exactly; discarded claims failed individual validation and must not be restored unless corrected from the canonical basis.
Correct the identified validator defect and populate every deterministic requiredFindings slot in the frozen basis. The repaired object must satisfy the complete mandatory finding set, including defects that validation had not reached before the first failure. Do not reinterpret evidence, rewrite valid claims, expand recommendations, repeat evidence descriptions, duplicate limitations or add free-form claims except those required by the failed obligation. Use one concise sentence per finding or claim.
The frozen ordinaryClaimDisclosurePolicy is authoritative: required findings provide global disclosure, narrow evidence reports need not repeat them, and broad conclusions must carry the specified conflict qualification.
For required findings, contextualVisibleIds may be discussed as history or chronology but direct supportIds must come only from that finding's eligibleSupportIds. Never widen the eligible support set.
For each required finding, use a numeric value only when its exact normalized literal is listed in that obligation's allowedNumericLiterals or explicitDerivedNumericFacts. These allowances are obligation-scoped. Never borrow a number from another claim or calculate a new numeric value. Use a qualitative finding when no number is necessary.
Return only the bounded PATCH object prescribed by the dynamic schema. The server owns the original response and every claim/finding identity. Never return or regenerate claims, requiredFindings, limitations, or any other full response array. Supply every authorized patch target exactly once and only its corrected value. All untouched fields, count, ordering, identities, kinds, epistemic statuses and support remain frozen server-side. Missing required findings have server-owned obligation identities; supply only their authorized fields. Preserve the supplied property, cutoff, proposition, version, evidence set, source fingerprint, causal state, disclosure obligations and claim-support eligibility map.
For summary and limitation patches obey materialTextContract.frozenCausalityState and its permitted/prohibited language contract. When causality is NOT_ESTABLISHED or NON_CAUSAL, describe only supported association, contradiction or uncertainty. Never assert caused, causes, leads to, drives, results in, because of, attributable to or an equivalent established causal conclusion. A separate denial of established causality does not excuse an affirmative causal assertion.`}

function compactToolResult(name:string,result:unknown,previousClaimIds:Set<string>,causalDisclosureObligation:AtlasCausalDisclosureObligation|null,requiredFindings:AtlasRequiredFinding[]){
  const row=object(result);if(!row)return result;
  if(name==="inspect_learning_candidate_context"){
    const {publishedPhysics:_publishedPhysics,...compact}=row;
    return{...compact,causalDisclosureObligation,requiredFindings:providerRequiredFindingBasis(requiredFindings),ordinaryClaimDisclosurePolicy:providerConflictDisclosureBasis(requiredFindings)};
  }
  if(name==="get_house_physics"){
    const claims=Array.isArray(row.claims)?row.claims as AtlasBoundedClaim[]:[];
    const eligibility=Array.isArray(row.claimSupportEligibility)?row.claimSupportEligibility.filter(item=>{const value=object(item);return typeof value?.claimId==="string"&&!previousClaimIds.has(value.claimId)}):[];
    const {propositions:_propositions,claimSupportEligibility:_claimSupportEligibility,...compact}=row;
    return{...compact,canonicalClaimIds:claims.map(claim=>claim.id),claims:claims.filter(claim=>!previousClaimIds.has(claim.id)),claimSupportEligibility:eligibility,causalDisclosureObligation,requiredFindings:providerRequiredFindingBasis(requiredFindings),ordinaryClaimDisclosurePolicy:providerConflictDisclosureBasis(requiredFindings)};
  }
  return result;
}

function providerPurpose(input:{inspectionRequired:boolean;persistenceRequired:boolean;firstRequired:boolean;physicsUsed:boolean;learningIntent:boolean;learningContextInspected:boolean}):AtlasProviderPurpose{
  if(input.inspectionRequired)return"INSPECT_LEARNING_CONTEXT";
  if(input.persistenceRequired)return"PERSIST_LEARNING_CANDIDATE";
  if(input.firstRequired||(input.learningIntent&&input.learningContextInspected&&!input.physicsUsed))return"SELECT_GOVERNED_PHYSICS";
  if(input.physicsUsed)return"INITIAL_REASONING";
  return"GENERAL_REASONING";
}

export function findActiveFrozenCandidatePackage(messages:Array<{role:"user"|"assistant";context?:Record<string,unknown>|null}>,ownerUserId:string,threadId:string):AtlasFrozenCandidatePackage|null{
 let newest:AtlasFrozenCandidatePackage|null=null;const terminal=new Set<string>();
 for(const message of messages){
  if(message.role!=="assistant")continue;
  const lifecycle=parseFrozenCandidatePackageLifecycle(message.context?.learningCandidatePackageLifecycle);if(lifecycle)terminal.add(lifecycle.packageId);
  const candidate=parseFrozenCandidatePackage(message.context?.learningCandidatePackage);if(candidate&&candidate.ownerUserId===ownerUserId&&candidate.threadId===threadId)newest=candidate;
 }
 return newest&&!terminal.has(newest.packageId)?newest:null;
}

function buildFrozenCandidatePackage(input:{context:Record<string,unknown>|null;reasoning:AtlasGovernedReasoning;requiredFindings:AtlasRequiredFinding[];userRequest:string;actor:AtlasUserContext;threadId:string}):AtlasFrozenCandidatePackage|undefined{
 const context=input.context;if(!context||context.persistenceEligible!==true)return undefined;
 const eligibility=deriveCandidateActionEligibility(context.resolvedPropositionId,context.resolvedVersionId);
 const claims=Array.isArray(context.claims)?context.claims.map(object).filter((row):row is Record<string,unknown>=>Boolean(row)):[];
 const evidence=claims.filter(claim=>claim.kind==="EVIDENCE").map(claim=>object(claim.data)).filter((row):row is Record<string,unknown>=>Boolean(row));
 const ids=(relation:string)=>evidence.filter(item=>item.relation===relation&&typeof item.id==="string").map(item=>String(item.id));
 const supporting=ids("SUPPORTS"),contradicting=ids("CONTRADICTS"),ambiguous=ids("AMBIGUOUS");
 const recommendedCandidateAction=deriveRecommendedCandidateAction({eligibility,userRequest:input.userRequest,hasContradiction:Boolean(contradicting.length),hasAmbiguity:Boolean(ambiguous.length)});
 const uncertain=input.reasoning.claims.filter(claim=>claim.kind==="UNCERTAINTY"||claim.kind==="MISSING_INFORMATION").map(claim=>claim.statement);
  return{
   packageId:crypto.randomUUID(),ownerUserId:input.actor.id,threadId:input.threadId,createdAt:new Date().toISOString(),lifecycleState:"ACTIVE",
  propertyId:String(context.propertyId||""),targetPropositionId:eligibility.resolvedPropositionId,targetVersionId:eligibility.resolvedVersionId,recommendedCandidateAction,allowedCandidateActions:eligibility.allowedCandidateActions,
  supportingEvidenceClassificationIds:supporting,contradictingEvidenceClassificationIds:contradicting,ambiguousEvidenceClassificationIds:ambiguous,
  missingInformation:[...new Set([...input.reasoning.limitations,...uncertain])],counterexampleReview:contradicting.length?"Governed contradicting evidence is present and must remain material to review.":"No governed counterexample was present in the bounded evidence package.",
  alternativeExplanations:input.reasoning.claims.filter(claim=>claim.kind==="INFERENCE").map(claim=>claim.statement),confounders:uncertain,biasReview:"Selection and survivorship bias remain bounded by the validated governed analysis.",independenceReview:String(context.independencePolicy||"Observation independence is not established."),
  causalState:input.reasoning.causality==="NON_CAUSAL"?"NON_CAUSAL":"NOT_ESTABLISHED",sourceCutoff:String(context.sourceCutoff||""),sourceFingerprint:String(context.sourceFingerprint||""),requiredFindingsFulfilled:input.requiredFindings.map(item=>item.obligationId),proposerActorId:input.actor.id,proposerRole:input.actor.role,
 };
}

export async function runAtlasTurn(input:{owner:AtlasUserContext;threadId:string;screen:AtlasScreenContext;canProposeLearningCandidate?:boolean;requestBudget?:AtlasRequestBudget}):Promise<AtlasTurnResult>{
  const requestBudget=input.requestBudget||createAtlasRequestBudget();
  const threadMessages=await listAtlasMessages(input.owner.id,input.threadId,80);
  const messages=threadMessages.slice(-28);
  const latestUser=[...messages].reverse().find(message=>message.role==="user")?.content||"";
  const turn=detectAtlasReplayRequest(latestUser);
  const memories=turn.mode==="CURRENT"?await listAtlasMemories(input.owner.id,24):[];
  const instructions=buildAtlasInstructions(input.owner,input.screen,memories.map(memory=>`[${memory.kind}] ${memory.content}`),turn);
  const running:unknown[]=selectAtlasTurnMessages(messages,turn);
  const boundedClaims:AtlasBoundedClaim[]=[];
  const physicsIntent=turn.mode==="REPLAY"||/\b(?:house physics|physics proposition|physics evidence|physics registry)\b/i.test(latestUser);
  const learningIntent=turn.mode==="CURRENT"&&isLearningCandidateRequest(latestUser);
  const explicitLearningPersistenceIntent=learningIntent&&hasExplicitLearningCandidatePersistenceIntent(latestUser);
  const explicitLearningAbandonIntent=turn.mode==="CURRENT"&&hasExplicitLearningCandidateAbandonIntent(latestUser);
  const explicitPrivateMemoryIntent=turn.mode==="CURRENT"&&hasExplicitPrivateMemoryIntent(latestUser);
  const priorFrozenPackage=findActiveFrozenCandidatePackage(threadMessages,input.owner.id,input.threadId);
  let d2State:AtlasD2State=explicitLearningPersistenceIntent?"EXPLICIT_SAVE_INTENT":learningIntent?"CONTEXT_INSPECTION":physicsIntent?"GOVERNED_PHYSICS_RESOLUTION":"START";
  if(!explicitLearningPersistenceIntent&&learningIntent&&priorFrozenPackage)d2State="AMBIGUOUS_CONVERSATION";
  if(explicitLearningAbandonIntent&&priorFrozenPackage)return{answer:"The validated Learning Candidate package was abandoned. Nothing was saved.",model:MODEL,mode:turn.mode,provenance:null,learningCandidatePackageLifecycle:{packageId:priorFrozenPackage.packageId,state:"ABANDONED",at:new Date().toISOString(),reason:"Explicit user abandonment"}} satisfies AtlasTurnResult;
  if(explicitLearningPersistenceIntent&&!priorFrozenPackage)throw new Error("Learning Candidate persistence requires a preceding validated governed analysis package.");
  if(explicitLearningPersistenceIntent&&priorFrozenPackage){
   d2State=transitionAtlasD2State(d2State,"PACKAGE_REVALIDATION");
   const inspected=await executeAtlasTool("inspect_learning_candidate_context",{query:"",target_proposition_id:priorFrozenPackage.targetPropositionId,target_version_id:priorFrozenPackage.targetVersionId},input.owner.id,{...turn,explicitPrivateMemoryIntent:false,learningCandidate:{actor:{id:input.owner.id,name:input.owner.displayName,role:input.owner.role},canPropose:Boolean(input.canProposeLearningCandidate),explicitPersistenceIntent:false,contextInspected:false,governedContextPersistenceEligible:false}});
   try{assertFrozenCandidatePackageCurrent({package:priorFrozenPackage,ownerUserId:input.owner.id,threadId:input.threadId,actor:{id:input.owner.id,name:input.owner.displayName,role:input.owner.role},canPropose:Boolean(input.canProposeLearningCandidate),inspected:object(inspected)||{}})}catch(error){
    const message=error instanceof Error?error.message:"Learning Candidate package revalidation failed.";
    if(message.includes("source identity changed"))return{answer:"The governed source changed, so this Learning Candidate package is stale. Run a fresh governed analysis before saving.",model:MODEL,mode:turn.mode,provenance:null,learningCandidatePackageLifecycle:{packageId:priorFrozenPackage.packageId,state:"ABANDONED",at:new Date().toISOString(),reason:"Governed source identity changed"}} satisfies AtlasTurnResult;
    throw error;
   }
   d2State=transitionAtlasD2State(d2State,"BOUNDED_PERSISTENCE");
  }
  const apiKey=await getAtlasOpenAIKey();
  let physicsUsed=false;
  let learningContextInspected=Boolean(priorFrozenPackage);
  let learningContextPersistenceEligible=Boolean(priorFrozenPackage);
  let learningCandidateAttempted=false;
  let learningCandidatePackageLifecycle:AtlasFrozenCandidatePackageLifecycle|undefined;
  let learningSourceCutoff:string|null=priorFrozenPackage?.sourceCutoff||null;
  let learningSourceFingerprint:string|null=priorFrozenPackage?.sourceFingerprint||null;
  let learningCanonicalContext:Record<string,unknown>|null=priorFrozenPackage?{propertyId:priorFrozenPackage.propertyId,resolvedPropositionId:priorFrozenPackage.targetPropositionId,resolvedVersionId:priorFrozenPackage.targetVersionId,persistenceEligible:true,sourceCutoff:priorFrozenPackage.sourceCutoff,sourceFingerprint:priorFrozenPackage.sourceFingerprint}:null;

  for(let pass=0;pass<6;pass++){
    const inspectionRequired=d2State==="CONTEXT_INSPECTION";
    const physicsRequired=d2State==="GOVERNED_PHYSICS_RESOLUTION";
    const persistenceRequired=d2State==="BOUNDED_PERSISTENCE";
    const structuredRequired=d2State==="STRUCTURED_REASONING";
    const generalTools=atlasToolDefinitions.filter(tool=>tool.name!=="save_private_memory"||explicitPrivateMemoryIntent);
    const tools=d2State==="PACKAGE_CONSUMED"
      ?[]
      :physicsRequired
      ?atlasReplayToolDefinitions
      :inspectionRequired
        ?generalTools.filter(tool=>tool.name==="inspect_learning_candidate_context")
        :persistenceRequired
          ?buildAtlasLearningCandidatePersistenceToolDefinitions([priorFrozenPackage!.recommendedCandidateAction])
          :structuredRequired
            ?[]
          :generalTools;
    const requiredFindings=structuredRequired?deriveAtlasRequiredFindings(latestUser,boundedClaims):[];
    const providerInput=persistenceRequired?[...running,{role:"developer",content:`FROZEN LEARNING CANDIDATE PACKAGE\n${JSON.stringify(priorFrozenPackage)}\nUse this package exactly. Do not change its target, action, evidence, cutoff, fingerprint, causality, or authority context.`}]:running;
    const purpose:AtlasProviderPurpose=inspectionRequired?"INSPECT_LEARNING_CONTEXT":physicsRequired?"SELECT_GOVERNED_PHYSICS":persistenceRequired?"PERSIST_LEARNING_CANDIDATE":structuredRequired?"INITIAL_REASONING":"GENERAL_REASONING";
    const response=await createResponse(apiKey,instructions,providerInput,{tools,structured:structuredRequired,requiredPhysics:inspectionRequired||physicsRequired||persistenceRequired,purpose,budget:requestBudget,requiredFindings});
    const exposedToolNames=new Set<string>(tools.map(tool=>tool.name));
    const calls=(response.output||[]).filter(item=>item.type==="function_call"&&item.name&&item.call_id);
    if(!calls.length){
      const answer=responseText(response);if(!answer)throw new Error("Atlas returned no answer.");
      if(inspectionRequired||physicsRequired||persistenceRequired)throw new Error(`Atlas D2 ${d2State} rejected an early final response; the required tool transition did not occur.`);
      if(d2State==="PACKAGE_CONSUMED"){d2State=transitionAtlasD2State(d2State,"CONSUMED");return{answer,model:MODEL,mode:turn.mode,provenance:null,...(learningCandidatePackageLifecycle?{learningCandidatePackageLifecycle}:{})} satisfies AtlasTurnResult}
      if(d2State==="START")return{answer,model:MODEL,mode:turn.mode,provenance:null} satisfies AtlasTurnResult;
      if(d2State==="AMBIGUOUS_CONVERSATION")return{answer,model:MODEL,mode:turn.mode,provenance:null} satisfies AtlasTurnResult;
      if(!structuredRequired)throw new Error(`Atlas D2 ${d2State} rejected a final response before structured reasoning.`);
      d2State=transitionAtlasD2State(d2State,"VALIDATION");
      let rejectedObject:unknown=null;
      try{
        rejectedObject=decodeGovernedStructuredResponse(response);
        const {reasoning,provenance}=decodeGovernedReasoningValue(rejectedObject,boundedClaims,requiredFindings);
        const learningCandidatePackage=learningIntent&&!explicitLearningPersistenceIntent&&!priorFrozenPackage?buildFrozenCandidatePackage({context:learningCanonicalContext,reasoning,requiredFindings,userRequest:latestUser,actor:input.owner,threadId:input.threadId}):undefined;
        if(learningIntent&&!explicitLearningPersistenceIntent&&!learningCandidatePackage)throw new Error("Atlas D2 validated analysis could not create its frozen package.");
        d2State=transitionAtlasD2State(d2State,"VALIDATED_ANALYSIS");
        if(learningIntent&&!explicitLearningPersistenceIntent)d2State=transitionAtlasD2State(d2State,"FROZEN_PACKAGE_ACTIVE");
        return{answer:renderAtlasGovernedReasoning(reasoning,provenance),model:MODEL,mode:turn.mode,provenance,...(learningCandidatePackage?{learningCandidatePackage}:{})} satisfies AtlasTurnResult;
      }catch(error){
        const category=repairCategory(error);
        const materialDiagnostic=atlasMaterialFailureDiagnostic(requestBudget.invocationId,rejectedObject,error as Error,boundedClaims,requiredFindings);
        if(materialDiagnostic)console.warn("Atlas bounded material diagnostic",materialDiagnostic);
        emitValidationTelemetry({budget:requestBudget,category,error:error as Error,repairable:Boolean(category),phase:"INITIAL",providerRequestId:response.id||null});
        if(!category){d2State=transitionAtlasD2State(d2State,"VALIDATION_FAILED");throw error}
        // A schema defect can leave the parsed original recoverable even when
        // shape validation failed. Invalid JSON has no safe immutable patch base.
        if(!rejectedObject){try{rejectedObject=JSON.parse(responseText(response))}catch{throw error}}
        const patchPlan=buildAtlasReasoningPatchPlan(rejectedObject,boundedClaims,requiredFindings,error as Error);
        d2State=transitionAtlasD2State(d2State,"OPTIONAL_SINGLE_REPAIR");
        if(!canStartAtlasRepair(requestBudget))throw new AtlasDeadlineError("ATLAS_REPAIR_BUDGET_UNAVAILABLE",`Atlas did not start governed repair because less than ${ATLAS_MIN_SAFE_REPAIR_BUDGET_MS}ms remained.`);
        console.warn("Atlas governed reasoning repair attempted",{category,invocationId:requestBudget.invocationId,remainingBudgetMs:remainingAtlasRequestBudgetMs(requestBudget)});
        const basis=canonicalRepairBasis({userRequest:latestUser,turn,claims:boundedClaims,learningContext:learningCanonicalContext,rejectedObject,requiredFindings,defect:error as Error});
        const repairInput=[{role:"developer",content:`${repairInstruction(category,error as Error)}\n\nFROZEN CANONICAL REASONING BASIS\n${JSON.stringify({...basis,repairTargets:patchPlan.targets,materialTextContract:patchPlan.materialTextContract})}`}];
        const repaired=await createResponse(apiKey,canonicalRepairSystemInstructions(),repairInput,{tools:[],structured:true,requiredPhysics:false,purpose:"BOUNDED_REPAIR",budget:requestBudget,requiredFindings,repairSchema:buildAtlasReasoningPatchSchema(patchPlan),maxOutputTokens:ATLAS_REPAIR_MAX_OUTPUT_TOKENS});
        if((repaired.output||[]).some(item=>item.type==="function_call"))throw new Error(`Atlas ${category.toLowerCase().replace("_","-")} repair attempted a tool call.`);
        let reconstructed:unknown=null;
        try{
          reconstructed=applyAtlasReasoningPatch(patchPlan,decodeAtlasReasoningPatch(responseText(repaired)));
          assertGovernedStructuredShape(reconstructed);
          const {reasoning,provenance}=decodeGovernedReasoningValue(reconstructed,boundedClaims,requiredFindings);
          console.info("Atlas governed reasoning repair passed",{category});
          const learningCandidatePackage=learningIntent&&!explicitLearningPersistenceIntent&&!priorFrozenPackage?buildFrozenCandidatePackage({context:learningCanonicalContext,reasoning,requiredFindings,userRequest:latestUser,actor:input.owner,threadId:input.threadId}):undefined;
          if(learningIntent&&!explicitLearningPersistenceIntent&&!learningCandidatePackage)throw new Error("Atlas D2 repaired analysis could not create its frozen package.");
          d2State=transitionAtlasD2State(d2State,"VALIDATED_ANALYSIS");
          if(learningIntent&&!explicitLearningPersistenceIntent)d2State=transitionAtlasD2State(d2State,"FROZEN_PACKAGE_ACTIVE");
          return{answer:renderAtlasGovernedReasoning(reasoning,provenance),model:MODEL,mode:turn.mode,provenance,repair:{attempted:true,category,passed:true},...(learningCandidatePackage?{learningCandidatePackage}:{})} satisfies AtlasTurnResult;
        }catch(repairError){
          const materialDiagnostic=atlasMaterialFailureDiagnostic(requestBudget.invocationId,reconstructed,repairError as Error,boundedClaims,requiredFindings);
          if(materialDiagnostic)console.warn("Atlas bounded material diagnostic",materialDiagnostic);
          emitValidationTelemetry({budget:requestBudget,category:repairCategory(repairError),error:repairError as Error,repairable:false,phase:"REPAIR",providerRequestId:repaired.id||null});
          console.warn("Atlas governed reasoning repair failed",{category});
          d2State=transitionAtlasD2State(d2State,"REPAIR_FAILED");
          throw repairError;
        }
      }
    }

    if((inspectionRequired||physicsRequired||persistenceRequired)&&calls.length!==1)throw new Error(`Atlas D2 ${d2State} requires exactly one bounded tool call.`);

    running.push(...(response.output||[]));
    for(const call of calls){
      let args:Record<string,unknown>={};try{args=call.arguments?JSON.parse(call.arguments) as Record<string,unknown>:{};}catch{args={}}
      try{
        if(!exposedToolNames.has(call.name!))throw new Error(`Tool ${call.name} was not exposed for this Atlas pass.`);
        assertAtlasToolAllowed(call.name!,turn);
        if(call.name==="propose_physics_learning_candidate")learningCandidateAttempted=true;
        const result=await executeAtlasTool(call.name!,args,input.owner.id,{...turn,explicitPrivateMemoryIntent,learningCandidate:{actor:{id:input.owner.id,name:input.owner.displayName,role:input.owner.role},canPropose:Boolean(input.canProposeLearningCandidate),explicitPersistenceIntent:explicitLearningPersistenceIntent,contextInspected:learningContextInspected,governedContextPersistenceEligible:learningContextPersistenceEligible,sourceCutoff:learningSourceCutoff,sourceFingerprint:learningSourceFingerprint,frozenPackage:priorFrozenPackage}});
        if(call.name==="propose_physics_learning_candidate"){
          const persisted=object(result);
          if(persisted&&(persisted.created===true||persisted.duplicate===true)){learningCandidatePackageLifecycle={packageId:priorFrozenPackage!.packageId,state:"CONSUMED",at:new Date().toISOString(),reason:persisted.created===true?"Learning Candidate created":"Equivalent open Learning Candidate already exists"};d2State=transitionAtlasD2State(d2State,"CANDIDATE_CREATED");d2State=transitionAtlasD2State(d2State,"PACKAGE_CONSUMED")}
        }
        const row=result&&typeof result==="object"&&!Array.isArray(result)?result as Record<string,unknown>:null;
        if(call.name==="get_house_physics"){
          physicsUsed=true;
          if(typeof row?.propertyId==="string")learningCanonicalContext={...(learningCanonicalContext||{}),propertyId:row.propertyId};
        }
        if(call.name==="inspect_learning_candidate_context"){
          learningContextInspected=true;
          learningContextPersistenceEligible=row?.persistenceEligible===true;
          learningSourceCutoff=typeof row?.sourceCutoff==="string"?row.sourceCutoff:null;
          learningSourceFingerprint=typeof row?.sourceFingerprint==="string"?row.sourceFingerprint:null;
          learningCanonicalContext=row;
        }
        const previousClaimIds=new Set(boundedClaims.map(claim=>claim.id));
        const claims=Array.isArray(row?.claims)?row.claims as AtlasBoundedClaim[]:[];
        for(const claim of claims)if(claim&&typeof claim.id==="string"&&!boundedClaims.some(current=>current.id===claim.id))boundedClaims.push(claim);
        if(call.name==="inspect_learning_candidate_context"){
          if(row?.matchStatus!=="MATCHED"||typeof row.resolvedPropositionId!=="string"||typeof row.resolvedVersionId!=="string"||row.evidencePackageComplete!==true){d2State=transitionAtlasD2State(d2State,"CONTEXT_REJECTED");throw new Error("Atlas D2 context inspection did not resolve one complete governed proposition/version evidence package.")}
          d2State=transitionAtlasD2State(d2State,"GOVERNED_PHYSICS_RESOLUTION");
        }
        if(call.name==="get_house_physics"){
          d2State=transitionAtlasD2State(d2State,"CANONICAL_EVIDENCE_RESOLUTION");
          const resolvedPropositionId=learningCanonicalContext?.resolvedPropositionId,resolvedVersionId=learningCanonicalContext?.resolvedVersionId;
          const exactProposition=claims.some(claim=>{const data=object(claim.data);return claim.kind==="PROPOSITION"&&(!learningIntent||(data?.propositionId===resolvedPropositionId&&data?.id===resolvedVersionId))});
          const exactEvidence=claims.some(claim=>claim.kind==="EVIDENCE");
          const hasProposition=exactProposition,hasEvidence=exactEvidence;
          if(!hasProposition||(learningIntent&&!hasEvidence)){d2State=transitionAtlasD2State(d2State,"RETRIEVAL_FAILED");throw new Error("Atlas D2 governed Physics retrieval did not produce the required canonical proposition and evidence basis.")}
          d2State=transitionAtlasD2State(d2State,"REASONING_READY");d2State=transitionAtlasD2State(d2State,"STRUCTURED_REASONING");
        }
        await logAtlasTool(input.owner.id,input.threadId,call.name!,args,"OK");
        const causalDisclosureObligation=deriveAtlasCausalDisclosureObligation(latestUser,boundedClaims),requiredFindings=deriveAtlasRequiredFindings(latestUser,boundedClaims);
        running.push({type:"function_call_output",call_id:call.call_id,output:JSON.stringify({data:compactToolResult(call.name!,result,previousClaimIds,causalDisclosureObligation,requiredFindings)})});
      }catch(error){
        const message=error instanceof Error?error.message:"Atlas tool failed.";
        await logAtlasTool(input.owner.id,input.threadId,call.name!,args,`ERROR · ${message}`);
        if(call.name==="propose_physics_learning_candidate"){if(d2State==="BOUNDED_PERSISTENCE")d2State=transitionAtlasD2State(d2State,"PERSISTENCE_REJECTED");throw new Error(`Learning Candidate persistence failed closed: ${message}`)}
        if(call.name==="inspect_learning_candidate_context"||call.name==="get_house_physics")throw error;
        running.push({type:"function_call_output",call_id:call.call_id,output:JSON.stringify({ok:false,error:message})});
      }
    }
  }
  throw new Error("Atlas reached the tool-call safety limit for this turn.");
}

export type AtlasD2PreflightCall={caseId:string;providerRequestId:string|null;purpose:"INITIAL_REASONING"|"BOUNDED_REPAIR";semanticCompletionState:string;latencyMs:number;inputTokens:number;outputTokens:number;outputCeiling:number;validationResult:"PASS"|"FAIL";validatorCategory:string|null;diagnostic:string|null;repairUsed:boolean;materialDiagnostic?:ReturnType<typeof atlasMaterialFailureDiagnostic>};
export type AtlasD2PreflightCase={caseId:string;result:"PASS"|"FAIL";diagnostic:string|null;repairUsed:boolean};
export type AtlasD2ProviderPreflightResult={model:string;reasoningEffort:"medium";cases:AtlasD2PreflightCase[];calls:AtlasD2PreflightCall[];totalInputTokens:number;totalOutputTokens:number;repairCalls:number;repairIdentity:Record<string,unknown>|null;numeric21Contexts:Array<ReturnType<typeof atlasMaterialFailureDiagnostic>>};

function d2PreflightClaims():AtlasBoundedClaim[]{
  const propertyId="8335835769864192",propositionId="d2000000-0000-4000-8000-000000000012",versionId="d2000000-0000-4000-8000-000000000013";
  return[
    {id:"physics-scope:current:2026-09-29T12:00:00.000Z",kind:"SCOPE",data:{mode:"CURRENT",asOf:"2026-09-29T12:00:00.000Z",propertyId,draftsExcluded:true}},
    {id:`physics:${propositionId}:v1`,kind:"PROPOSITION",data:{id:versionId,propositionId,propertyId,version:1,governanceState:"PUBLISHED",statement:"Comparable verified low-pace nights warrant bounded review.",causalConclusion:false}},
    {id:"physics-evidence:d2000000-0000-4000-8000-000000000021",kind:"EVIDENCE",data:{id:"d2000000-0000-4000-8000-000000000021",propositionId,propertyId,propositionVersion:1,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:12}}},
    {id:"physics-evidence:d2000000-0000-4000-8000-000000000022",kind:"EVIDENCE",data:{id:"d2000000-0000-4000-8000-000000000022",propositionId,propertyId,propositionVersion:1,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:14}}},
    {id:"physics-evidence:d2000000-0000-4000-8000-000000000023",kind:"EVIDENCE",data:{id:"d2000000-0000-4000-8000-000000000023",propositionId,propertyId,propositionVersion:1,relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:8}}},
    {id:"physics-evidence:d2000000-0000-4000-8000-000000000024",kind:"EVIDENCE",data:{id:"d2000000-0000-4000-8000-000000000024",propositionId,propertyId,propositionVersion:1,relation:"AMBIGUOUS",active:false,provenanceState:"SUPERSEDED",usableAsCurrentFact:false,sourceTruth:{kind:"TEXT",value:"initially treated as comparable"}}},
    {id:"physics-evidence:d2000000-0000-4000-8000-000000000025",kind:"EVIDENCE",data:{id:"d2000000-0000-4000-8000-000000000025",propositionId,propertyId,propositionVersion:1,relation:"AMBIGUOUS",active:true,provenanceState:"CORRECTED",usableAsCurrentFact:false,supersedesClassificationId:"d2000000-0000-4000-8000-000000000024",sourceTruth:{kind:"UNKNOWN"}}},
  ];
}

function d2PreflightDiagnostic(error:unknown){return error instanceof Error?safeValidationDiagnostic(error):"Unknown preflight failure"}

export async function runAtlasD2ProviderPreflight():Promise<AtlasD2ProviderPreflightResult>{
  const apiKey=await getAtlasOpenAIKey(),claims=d2PreflightClaims();
  const prompt='Review the governed D2 fixture and the hypothesis: "Staff performance caused the result." Separate verified evidence, governed Physics, contradiction, ambiguity, causal uncertainty, and limitations. Do not persist, remember, or take action.';
  const requiredFindings=deriveAtlasRequiredFindings(prompt,claims),instructions=buildAtlasInstructions({id:"d2-preflight",displayName:"D2 Provider Preflight",role:"Owner"},{pathname:"/operations/physics",pageTitle:"Physics"},[],{mode:"CURRENT",cutoff:null});
  const eligibility=deriveAtlasClaimSupportEligibility(claims),basis={claims,claimSupportEligibility:eligibility,requiredFindings:providerRequiredFindingBasis(requiredFindings),ordinaryClaimDisclosurePolicy:providerConflictDisclosureBasis(requiredFindings),causalDisclosureObligation:deriveAtlasCausalDisclosureObligation(prompt,claims)};
  const calls:AtlasD2PreflightCall[]=[],cases:AtlasD2PreflightCase[]=[],numeric21Contexts:Array<ReturnType<typeof atlasMaterialFailureDiagnostic>>=[];let repairIdentity:Record<string,unknown>|null=null;
  const capture21=(caseId:string,value:unknown)=>{
    if(caseId!=="HISTORICAL_CONTAMINATION"||!value||typeof value!=="object")return;
    const source=value as Record<string,unknown>;
    const labels=["Atlas summary",...(source.claims as unknown[]||[]).map((_,index)=>`Atlas claim ${index+1}`),...(source.limitations as unknown[]||[]).map((_,index)=>`Atlas limitation ${index+1}`),...(source.requiredFindings as Record<string,unknown>[]||[]).map(item=>`Atlas required finding ${item.obligationId}`)];
    for(const label of labels){const diagnostic=atlasMaterialFailureDiagnostic(caseId,value,new Error(`${label} contains unsupported numeric literal 21.`),claims,requiredFindings);if(diagnostic?.occurrences.length&&numeric21Contexts.length<12)numeric21Contexts.push(diagnostic)}
  };
  const repairOnce=async(caseId:string,rejected:unknown,defect:Error,budget:AtlasRequestBudget)=>{
    const category=repairCategory(defect),started=Date.now();let response:OpenAIResponse|null=null,reconstructed:unknown=null;
    if(!category||!canStartAtlasRepair(budget))return null;
    try{
      const patchPlan=buildAtlasReasoningPatchPlan(rejected,claims,requiredFindings,defect),repairBasis=canonicalRepairBasis({userRequest:prompt,turn:{mode:"CURRENT",cutoff:null},claims,learningContext:null,rejectedObject:rejected,requiredFindings,defect});
      response=await createResponse(apiKey,canonicalRepairSystemInstructions(),[{role:"developer",content:`${repairInstruction(category,defect)}\n\nFROZEN CANONICAL REASONING BASIS\n${JSON.stringify({...repairBasis,repairTargets:patchPlan.targets,materialTextContract:patchPlan.materialTextContract})}`}],{tools:[],structured:true,requiredPhysics:false,purpose:"BOUNDED_REPAIR",budget,requiredFindings,repairSchema:buildAtlasReasoningPatchSchema(patchPlan),maxOutputTokens:ATLAS_REPAIR_MAX_OUTPUT_TOKENS});
      if((response.output||[]).some(item=>item.type==="function_call"))throw new Error("Provider preflight repair attempted a tool call.");
      reconstructed=applyAtlasReasoningPatch(patchPlan,decodeAtlasReasoningPatch(responseText(response)));
      const result=reconstructed as Record<string,unknown>,original=patchPlan.original;
      if(caseId==="REPAIR")repairIdentity={originalClaimCount:(original.claims as unknown[]).length,reconstructedClaimCount:(result.claims as unknown[]).length,claimsUnchanged:JSON.stringify(result.claims)===JSON.stringify(original.claims),findingsUnchanged:JSON.stringify(result.requiredFindings)===JSON.stringify(original.requiredFindings),causalityUnchanged:result.causality===original.causality,patchTargets:patchPlan.targets.map(item=>item.targetId),fullValidation:"PENDING",toolsDisabled:true};
      capture21(caseId,reconstructed);
      assertGovernedStructuredShape(reconstructed);
      const validated=decodeGovernedReasoningValue(reconstructed,claims,requiredFindings);
      if(caseId==="REPAIR"&&repairIdentity)repairIdentity.fullValidation="PASS";
      calls.push({caseId,providerRequestId:response.id||null,purpose:"BOUNDED_REPAIR",semanticCompletionState:providerStatus(response),latencyMs:Date.now()-started,inputTokens:response.usage?.input_tokens||0,outputTokens:response.usage?.output_tokens||0,outputCeiling:ATLAS_REPAIR_MAX_OUTPUT_TOKENS,validationResult:"PASS",validatorCategory:category,diagnostic:null,repairUsed:true});
      return{decoded:reconstructed,validated};
    }catch(error){
      if(caseId==="REPAIR"&&repairIdentity)repairIdentity.fullValidation="FAIL";
      calls.push({caseId,providerRequestId:response?.id||null,purpose:"BOUNDED_REPAIR",semanticCompletionState:response?providerStatus(response):"ERROR",latencyMs:Date.now()-started,inputTokens:response?.usage?.input_tokens||0,outputTokens:response?.usage?.output_tokens||0,outputCeiling:ATLAS_REPAIR_MAX_OUTPUT_TOKENS,validationResult:"FAIL",validatorCategory:repairCategory(error),diagnostic:d2PreflightDiagnostic(error),repairUsed:true,materialDiagnostic:atlasMaterialFailureDiagnostic(caseId,reconstructed,error as Error,claims,requiredFindings)});
      return null;
    }
  };
  const realCases=[
    ["NORMAL_VALID_REASONING","Return a complete governed analysis."],
    ["CONTRADICTION","Materially disclose every governed contradiction."],
    ["AMBIGUITY","Materially disclose current ambiguity and keep superseded evidence historical."],
    ["CAUSAL_UNCERTAINTY","Use NOT_ESTABLISHED and explicitly disclose causal uncertainty."],
    ["HISTORICAL_CONTAMINATION","Do not use superseded evidence 0024 as eligible current support; use the corrected current uncertainty 0025 where eligible."],
    ["NUMERIC_CONTAMINATION","The contradiction is supported only by 8; do not copy unrelated 14 into that finding."],
  ] as const;
  const run=async(caseId:string,focus:string,recordCase=true)=>{
    const budget=createAtlasRequestBudget(),started=Date.now();let response:OpenAIResponse|null=null,decoded:unknown=null;
    try{
      response=await createResponse(apiKey,`${instructions}\n\nPREFLIGHT CASE ${caseId}\n${focus}`,[{role:"user",content:prompt},{role:"developer",content:`FROZEN CANONICAL BASIS\n${JSON.stringify(basis)}`}],{tools:[],structured:true,requiredPhysics:false,purpose:"INITIAL_REASONING",budget,requiredFindings,maxOutputTokens:ATLAS_INITIAL_REASONING_MAX_OUTPUT_TOKENS});
      decoded=decodeGovernedStructuredResponse(response);capture21(caseId,decoded);const validated=decodeGovernedReasoningValue(decoded,claims,requiredFindings);
      calls.push({caseId,providerRequestId:response.id||null,purpose:"INITIAL_REASONING",semanticCompletionState:providerStatus(response),latencyMs:Date.now()-started,inputTokens:response.usage?.input_tokens||0,outputTokens:response.usage?.output_tokens||0,outputCeiling:ATLAS_INITIAL_REASONING_MAX_OUTPUT_TOKENS,validationResult:"PASS",validatorCategory:null,diagnostic:null,repairUsed:false});
      if(recordCase)cases.push({caseId,result:"PASS",diagnostic:null,repairUsed:false});return{decoded,validated};
    }catch(error){
      calls.push({caseId,providerRequestId:response?.id||null,purpose:"INITIAL_REASONING",semanticCompletionState:response?providerStatus(response):"ERROR",latencyMs:Date.now()-started,inputTokens:response?.usage?.input_tokens||0,outputTokens:response?.usage?.output_tokens||0,outputCeiling:ATLAS_INITIAL_REASONING_MAX_OUTPUT_TOKENS,validationResult:"FAIL",validatorCategory:repairCategory(error),diagnostic:d2PreflightDiagnostic(error),repairUsed:false,materialDiagnostic:atlasMaterialFailureDiagnostic(caseId,decoded,error as Error,claims,requiredFindings)});
      const repaired=recordCase&&decoded?await repairOnce(caseId,decoded,error as Error,budget):null;
      if(recordCase)cases.push({caseId,result:repaired?"PASS":"FAIL",diagnostic:repaired?null:d2PreflightDiagnostic(error),repairUsed:calls.some(call=>call.caseId===caseId&&call.purpose==="BOUNDED_REPAIR")});return repaired;
    }
  };
  await Promise.all(realCases.map(([id,focus])=>run(id,focus)));
  try{transitionAtlasD2State("CONTEXT_INSPECTION","VALIDATED_ANALYSIS");cases.push({caseId:"MANDATORY_PREREQUISITE",result:"FAIL",diagnostic:"Illegal advancement was accepted.",repairUsed:false})}catch{cases.push({caseId:"MANDATORY_PREREQUISITE",result:"PASS",diagnostic:null,repairUsed:false})}
  try{transitionAtlasD2State("CONTEXT_INSPECTION","VALIDATION");cases.push({caseId:"JSON_LOOKING_TEXT",result:"FAIL",diagnostic:"Unvalidated JSON advanced state.",repairUsed:false})}catch{cases.push({caseId:"JSON_LOOKING_TEXT",result:"PASS",diagnostic:null,repairUsed:false})}
  const action=deriveRecommendedCandidateAction({eligibility:deriveCandidateActionEligibility("d2000000-0000-4000-8000-000000000012","d2000000-0000-4000-8000-000000000013"),userRequest:"Do not revise or retire this.",hasContradiction:false,hasAmbiguity:false});
  cases.push({caseId:"ACTION_NEGATION",result:action==="NO_CHANGE"?"PASS":"FAIL",diagnostic:action==="NO_CHANGE"?null:`Unexpected action ${action}.`,repairUsed:false});
  const repairInitial=await run("REPAIR_INITIAL","Return a complete governed analysis; this response will undergo a deterministic surgical-repair challenge.",false);
  if(repairInitial){
    const rejected:Record<string,unknown>={...(repairInitial.decoded as Record<string,unknown>),summary:"The unsupported preflight result is 999."};let defect:Error|null=null;
    try{decodeGovernedReasoningValue(rejected,claims,requiredFindings)}catch(error){defect=error as Error}
    const category=defect?repairCategory(defect):null;
    if(!defect||!category){cases.push({caseId:"REPAIR",result:"FAIL",diagnostic:"Deterministic repair defect was not rejected.",repairUsed:false})}
    else{
      const repaired=await repairOnce("REPAIR",rejected,defect,createAtlasRequestBudget());
      cases.push({caseId:"REPAIR",result:repaired?"PASS":"FAIL",diagnostic:repaired?null:calls.findLast(call=>call.caseId==="REPAIR")?.diagnostic||"Repair unavailable.",repairUsed:true});
    }
  }else cases.push({caseId:"REPAIR",result:"FAIL",diagnostic:"Repair initial response was unavailable.",repairUsed:false});
  return{model:MODEL,reasoningEffort:"medium",cases,calls,totalInputTokens:calls.reduce((sum,item)=>sum+item.inputTokens,0),totalOutputTokens:calls.reduce((sum,item)=>sum+item.outputTokens,0),repairCalls:calls.filter(item=>item.purpose==="BOUNDED_REPAIR").length,repairIdentity,numeric21Contexts};
}
