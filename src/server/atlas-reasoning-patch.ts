import {atlasHasEstablishedCausalAssertion,atlasMaterialCausalLanguageContract,deriveAtlasAllowedNumericLiterals,deriveAtlasClaimSupportEligibility,extractAtlasSemanticNumericLiterals,validateAtlasGovernedReasoning,type AtlasBoundedClaim,type AtlasRequiredFinding} from "@/domain/atlas-physics-reasoning";

type Row=Record<string,unknown>;
type Target={targetId:string;section:"summary"|"limitations"|"causality"|"claims"|"requiredFindings";index:number|null;field:string|null;obligationId?:string;valueSchema:Row};
export type AtlasReasoningPatchPlan={original:Row;targets:Target[];requiredFindings:AtlasRequiredFinding[];materialTextContract:{frozenCausalityState:unknown;language:typeof atlasMaterialCausalLanguageContract}};
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
const row=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const kinds=["FACT","GOVERNED_PHYSICS","INFERENCE","UNCERTAINTY","MISSING_INFORMATION","RECOMMENDATION"];
const statuses=["ESTABLISHED","BOUNDED_INFERENCE","UNKNOWN","AMBIGUOUS","NOT_ESTABLISHED","HISTORICAL"];

/** Claim identity is the original server-owned array slot. The provider never
 * receives a replacement claims/finding array or authority over slot identity. */
export function buildAtlasReasoningPatchPlan(value:unknown,boundedClaims:AtlasBoundedClaim[],requiredFindings:AtlasRequiredFinding[],defect:Error):AtlasReasoningPatchPlan{
  const source=row(value);
  if(!source||!Array.isArray(source.claims)||!source.claims.length||!Array.isArray(source.limitations)||!Array.isArray(source.requiredFindings))throw new Error("Atlas bounded patch has no reconstructible immutable response.");
  const original=clone(source),targets=new Map<string,Target>(),eligibility=deriveAtlasClaimSupportEligibility(boundedClaims);
  const add=(section:Target["section"],index:number|null,field:string|null,valueSchema:Row={type:"string"})=>{
    const targetId=`${section}${index===null?"":`[${index}]`}${field?`.${field}`:""}`;
    const obligationId=section==="requiredFindings"&&index!==null?String((original.requiredFindings as Row[])[index].obligationId):undefined;
    targets.set(targetId,{targetId,section,index,field,...(obligationId?{obligationId}:{}),valueSchema});
  };
  const claimTarget=(index:number,field:string)=>{
    const claim=row((original.claims as unknown[])[index]);if(!claim)throw new Error("Atlas patch cannot replace an invalid claim identity.");
    if(field==="supportingClaimIds"){
      const ids=eligibility.filter(item=>item.allowedUses.some(use=>use.kind===claim.kind&&use.epistemicStatuses.includes(claim.epistemicStatus as never))).map(item=>item.claimId);
      if(!ids.length)throw new Error("Atlas patch has no eligible canonical support.");
      add("claims",index,field,{type:"array",minItems:1,items:{type:"string",enum:ids}});
    }else add("claims",index,field,field==="kind"?{type:"string",enum:kinds}:field==="epistemicStatus"?{type:"string",enum:statuses}:{type:"string"});
  };
  const findingTarget=(index:number,field:string)=>{
    const finding=row((original.requiredFindings as unknown[])[index]),contract=requiredFindings.find(item=>item.obligationId===finding?.obligationId);
    if(!contract)throw new Error("Atlas patch cannot invent or replace an obligation identity.");
    add("requiredFindings",index,field,field==="supportIds"?{type:"array",minItems:1,items:{type:"string",enum:contract.eligibleSupportIds}}:field==="kind"?{type:"string",enum:contract.allowedClaimKinds}:field==="epistemicStatus"?{type:"string",const:contract.requiredEpistemicStatus}:{type:"string"});
  };
  const findingFields=(index:number,fields:string[])=>fields.forEach(field=>findingTarget(index,field));
  const diagnose=(error:Error)=>{
    const message=error.message,claimMatch=/Atlas claim (\d+)/.exec(message);
    if(claimMatch){
      const index=Number(claimMatch[1])-1;
      if(/numeric literal|hides conflicting/.test(message))claimTarget(index,"statement");
      else if(/non-canonical|unknown claim ID|no bounded support|duplicate support/.test(message))claimTarget(index,"supportingClaimIds");
      else if(/unsupported causality|unknown evidence|superseded evidence|current fact|epistemic|GOVERNED_PHYSICS without/.test(message)){
        claimTarget(index,"statement");claimTarget(index,"kind");claimTarget(index,"epistemicStatus");
      }else throw new Error(`Atlas patch cannot safely target diagnostic: ${message}`);
      return;
    }
    if(/Atlas summary/.test(message)){add("summary",null,null);return}
    const limitation=/Atlas limitation (\d+)/.exec(message);
    if(limitation){add("limitations",Number(limitation[1])-1,null);return}
    const finding=requiredFindings.find(item=>message.includes(item.obligationId));
    if(finding){
      const index=(original.requiredFindings as Row[]).findIndex(item=>item.obligationId===finding.obligationId);
      if(index<0)return; // Missing slots are added below from server-owned contracts.
      if(/numeric literal|does not disclose|explicitly address/.test(message))findingTarget(index,"statement");
      else if(/support|claim ID/.test(message))findingTarget(index,"supportIds");
      else if(/epistemic status/.test(message))findingTarget(index,"epistemicStatus");
      else if(/claim kind/.test(message))findingTarget(index,"kind");
      else findingFields(index,["kind","statement","epistemicStatus","supportIds"]);
      return;
    }
    if(/Atlas required finding \d+ is invalid/.test(message))return; // Each field is checked against its canonical contract below.
    if(/causality|causal reasoning|causal uncertainty obligation/.test(message)){add("causality",null,null,{type:"string",enum:requiredFindings.some(item=>item.obligationType==="CAUSAL_UNCERTAINTY")?["NOT_ESTABLISHED"]:["NON_CAUSAL","NOT_ESTABLISHED","ESTABLISHED"]});return}
    if(/missing required obligation|returned .* required findings/.test(message))return;
    const path=/\$\.(summary|causality|limitations\[\d+\]|claims\[\d+\]\.(?:kind|statement|epistemicStatus|supportingClaimIds))/.exec(message)?.[1];
    if(path){const item=/claims\[(\d+)\]\.(.+)/.exec(path),limit=/limitations\[(\d+)\]/.exec(path);if(item)claimTarget(Number(item[1]),item[2]);else if(limit)add("limitations",Number(limit[1]),null);else add(path as "summary"|"causality",null,null);return}
    throw new Error(`Atlas patch cannot safely target diagnostic: ${message}`);
  };
  diagnose(defect);
  // Discover independently invalid slots as well as the first thrown diagnostic.
  // No provider call or second retrieval is involved in this local inspection.
  (original.claims as unknown[]).forEach((value,index)=>{
    const claim=row(value);if(!claim)throw new Error("Atlas patch cannot replace an invalid claim identity.");
    let last:Error|null=null;
    for(const causality of["NON_CAUSAL","NOT_ESTABLISHED","ESTABLISHED"]){
      try{validateAtlasGovernedReasoning({summary:"Bounded reasoning.",claims:[claim],requiredFindings:original.requiredFindings,limitations:[],causality,actionExecuted:false,operationalMutation:false,causalConclusion:false},boundedClaims,requiredFindings);return}catch(error){
        last=error as Error;if(/Atlas claim 1/.test(last.message)){diagnose(new Error(last.message.replace("Atlas claim 1",`Atlas claim ${index+1}`)));return}
      }
    }
    if(last&&!/causal reasoning|causality|disclosure|required finding|required obligation/.test(last.message))throw last;
  });
  const seen=new Set<string>();
  (original.requiredFindings as unknown[]).forEach(value=>{
    const finding=row(value),id=finding?.obligationId;
    if(typeof id!=="string"||seen.has(id)||!requiredFindings.some(item=>item.obligationId===id))throw new Error("Atlas patch rejected duplicate or invented obligation identity.");
    seen.add(id);
  });
  for(const contract of requiredFindings){
    let index=(original.requiredFindings as Row[]).findIndex(item=>item.obligationId===contract.obligationId);
    if(index<0){
      index=(original.requiredFindings as Row[]).length;
      (original.requiredFindings as Row[]).push({obligationId:contract.obligationId,kind:contract.allowedClaimKinds[0],epistemicStatus:contract.requiredEpistemicStatus,statement:"",supportIds:[]});
      findingFields(index,["statement","supportIds"]);
      continue;
    }
    const finding=(original.requiredFindings as Row[])[index];
    if(!contract.allowedClaimKinds.includes(finding.kind as never))findingTarget(index,"kind");
    if(finding.epistemicStatus!==contract.requiredEpistemicStatus)findingTarget(index,"epistemicStatus");
    const ids=Array.isArray(finding.supportIds)?finding.supportIds:[];
    if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!contract.eligibleSupportIds.includes(String(id))))findingTarget(index,"supportIds");
    const statement=typeof finding.statement==="string"?finding.statement:"";
    const disclosure=contract.obligationType==="CONTRADICTION_DISCLOSURE"?/contradict|conflict|counterexample|weakens|argues against|contested/i:contract.obligationType==="AMBIGUITY_DISCLOSURE"?/ambiguous|uncertain|mixed|unsettled|not established|unknown/i:/\b(?:caused|causes|because of|led to|resulted in|causal|causality)\b/i;
    const numbers=new Set([...contract.allowedNumericLiterals,...contract.explicitDerivedNumericFacts.map(item=>item.literal)]);
    if(!statement||!disclosure.test(statement)||(contract.obligationType==="CAUSAL_UNCERTAINTY"&&!/not established|not supported|unknown|cannot be established/i.test(statement))||extractAtlasSemanticNumericLiterals(statement).some(number=>!numbers.has(number)))findingTarget(index,"statement");
  }
  const materialNumbers=new Set([
    ...(original.claims as Row[]).flatMap(claim=>{
      const ids=Array.isArray(claim.supportingClaimIds)?claim.supportingClaimIds:[],allowed=new Set(deriveAtlasAllowedNumericLiterals(boundedClaims.filter(item=>ids.includes(item.id)).map(item=>item.data)));
      // A targeted claim may recover its canonical value during this same patch.
      // Do not authorize rewriting an otherwise supported summary merely because
      // that claim currently contains the diagnosed bad literal.
      return[...allowed];
    }),
    ...(original.requiredFindings as Row[]).flatMap(finding=>{
      const contract=requiredFindings.find(item=>item.obligationId===finding.obligationId),allowed=new Set(contract?[...contract.allowedNumericLiterals,...contract.explicitDerivedNumericFacts.map(item=>item.literal)]:[]);
      return extractAtlasSemanticNumericLiterals(String(finding.statement||"")).filter(number=>allowed.has(number));
    }),
  ]);
  if(typeof original.summary==="string"&&extractAtlasSemanticNumericLiterals(original.summary).some(number=>!materialNumbers.has(number)))add("summary",null,null);
  if(typeof original.summary==="string"&&original.causality!=="ESTABLISHED"&&atlasHasEstablishedCausalAssertion(original.summary))add("summary",null,null);
  (original.limitations as unknown[]).forEach((value,index)=>{if(typeof value==="string"&&extractAtlasSemanticNumericLiterals(value).some(number=>!materialNumbers.has(number)))add("limitations",index,null)});
  if(!targets.size)throw new Error("Atlas patch has no authorized repair targets.");
  (original.limitations as unknown[]).forEach((value,index)=>{if(typeof value==="string"&&original.causality!=="ESTABLISHED"&&atlasHasEstablishedCausalAssertion(value))add("limitations",index,null)});
  return{original,targets:[...targets.values()],requiredFindings:clone(requiredFindings),materialTextContract:{frozenCausalityState:original.causality,language:atlasMaterialCausalLanguageContract}};
}

export function buildAtlasReasoningPatchSchema(plan:AtlasReasoningPatchPlan){
  return{type:"object",properties:{patches:{type:"object",properties:Object.fromEntries(plan.targets.map(target=>[target.targetId,{type:"object",properties:{value:target.valueSchema},required:["value"],additionalProperties:false}])),required:plan.targets.map(target=>target.targetId),additionalProperties:false}},required:["patches"],additionalProperties:false};
}

function assertKeys(value:Row,keys:string[]){if(Object.keys(value).length!==keys.length||keys.some(key=>!Object.hasOwn(value,key)))throw new Error("Atlas patch rejected missing, duplicate, extra or unauthorized repair target/field.")}
function assertValue(value:unknown,schema:Row){
  if(schema.type==="array"){
    if(!Array.isArray(value)||value.length<Number(schema.minItems||0)||new Set(value).size!==value.length)throw new Error("Atlas patch rejected invalid or duplicate support.");
    value.forEach(item=>assertValue(item,schema.items as Row));return;
  }
  if(typeof value!=="string"||(Array.isArray(schema.enum)&&!schema.enum.includes(value))||(schema.const!==undefined&&value!==schema.const))throw new Error("Atlas patch rejected unauthorized value or support widening.");
}

export function applyAtlasReasoningPatch(plan:AtlasReasoningPatchPlan,value:unknown){
  const patch=row(value);if(!patch)throw new Error("Atlas patch is not an object.");assertKeys(patch,["patches"]);
  const fields=row(patch.patches);if(!fields)throw new Error("Atlas patch has no bounded fields.");assertKeys(fields,plan.targets.map(target=>target.targetId));
  const result=clone(plan.original);
  for(const target of plan.targets){
    const item=row(fields[target.targetId]);if(!item)throw new Error("Atlas patch has an invalid repair target.");assertKeys(item,["value"]);assertValue(item.value,target.valueSchema);
    if(target.index===null)result[target.section]=clone(item.value);
    else if(target.field)(result[target.section] as Row[])[target.index][target.field]=clone(item.value);
    else(result[target.section] as unknown[])[target.index]=clone(item.value);
  }
  return result;
}

export function decodeAtlasReasoningPatch(text:string):unknown{
  // JSON.parse silently overwrites duplicate object keys. Detect duplicates
  // before parsing so a repeated target cannot masquerade as a single patch.
  const stack:Array<Set<string>|null>=[];
  for(let index=0;index<text.length;index++){
    const character=text[index];
    if(character==='"'){
      const start=index;
      for(index++;index<text.length;index++){if(text[index]==="\\"){index++;continue}if(text[index]==='"')break}
      let next=index+1;while(/\s/.test(text[next]||"")&&next<text.length)next++;
      if(text[next]===":"){
        const key=JSON.parse(text.slice(start,index+1)) as string,keys=stack[stack.length-1];
        if(keys?.has(key))throw new Error("Atlas patch rejected duplicate repair target/field.");keys?.add(key);
      }
    }else if(character==="{")stack.push(new Set());else if(character==="[")stack.push(null);else if(character==="}"||character==="]")stack.pop();
  }
  return JSON.parse(text);
}
