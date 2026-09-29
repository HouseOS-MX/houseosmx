import {classifyAtlasNumericOccurrences,deriveAtlasAllowedNumericLiterals,extractAtlasSemanticNumericLiterals,type AtlasBoundedClaim,type AtlasRequiredFinding} from "@/domain/atlas-physics-reasoning";

const row=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
const strings=(value:unknown)=>Array.isArray(value)?value.filter((item):item is string=>typeof item==="string"):[];
const bounded=(text:string)=>text.replace(/(?:Bearer\s+\S+|sk-[\w-]+|eyJ[\w.-]+)/gi,"[REDACTED]").slice(0,180);

/** Retain only the diagnosed field's bounded local context, never a response. */
export function atlasMaterialFailureDiagnostic(caseId:string,value:unknown,error:Error,claims:AtlasBoundedClaim[],contracts:AtlasRequiredFinding[]){
  const source=row(value);if(!source)return null;
  const message=error.message,claimMatch=/Atlas claim (\d+)/.exec(message),limitMatch=/Atlas limitation (\d+)/.exec(message);
  const findings=Array.isArray(source.requiredFindings)?source.requiredFindings:[],claimRows=Array.isArray(source.claims)?source.claims:[];
  const findingIndex=findings.findIndex(item=>{const id=row(item)?.obligationId;return typeof id==="string"&&message.includes(id)});
  const field=claimMatch?"claim":limitMatch?"limitation":findingIndex>=0?"requiredFinding":/Atlas summary/.test(message)?"summary":null;
  if(!field)return null;
  const index=claimMatch?Number(claimMatch[1])-1:limitMatch?Number(limitMatch[1])-1:findingIndex>=0?findingIndex:null;
  const item=field==="claim"?row(claimRows[index!]):field==="requiredFinding"?row(findings[index!]):null;
  const text=String(item?.statement??(field==="summary"?source.summary:(source.limitations as unknown[])?.[index!])??"");
  const supportIds=strings(item?.supportingClaimIds??item?.supportIds);
  const contract=contracts.find(contract=>contract.obligationId===item?.obligationId);
  const materialRows=[...claimRows,...findings].map(row).filter(Boolean);
  const allowedNumericLiterals=contract?[...contract.allowedNumericLiterals,...contract.explicitDerivedNumericFacts.map(fact=>fact.literal)]:item?deriveAtlasAllowedNumericLiterals(claims.filter(claim=>supportIds.includes(claim.id)).map(claim=>claim.data)):[...new Set(materialRows.flatMap(item=>extractAtlasSemanticNumericLiterals(String(item!.statement||""))))];
  const literal=/unsupported numeric literal (\S+)/.exec(message)?.[1]?.replace(/\.$/,"")??null;
  const occurrences=literal?classifyAtlasNumericOccurrences(text).filter(item=>item.literal===literal).slice(0,4).map(item=>({...item,excerpt:bounded(text.slice(Math.max(0,item.start-60),item.end+60))})):[];
  return{caseId:caseId.slice(0,100),field,index,normalizedUnsupportedLiteral:literal,citedSupportIds:supportIds.slice(0,16),allowedNumericLiterals:allowedNumericLiterals.slice(0,32),occurrences,...(!literal?{excerpt:bounded(text)}:{})};
}
