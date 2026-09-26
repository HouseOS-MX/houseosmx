import {apapachoFrontDeskLiveChecklists,apapachoFrontDeskLiveStandards} from "@/config/properties/apapacho-front-desk-live-standards";
import {apapachoCapacityChecklist,apapachoCapacityStandard} from "@/config/properties/apapacho-capacity-standard";
import {cloudbedsTurnoverChecklistV1,cloudbedsTurnoverStandardV1,stayoverCleanChecklistV1,stayoverCleanChecklistV2,stayoverCleanStandardV2} from "@/config/operations/stayover-bathroom";
import {apapachoDobCaptureStandardV1} from "@/config/properties/apapacho-dob-capture-standard";
import {apapachoNationalityCaptureStandardV1} from "@/config/properties/apapacho-nationality-capture-standard";
import type {ChecklistTemplateDefinition,StandardTemplateDefinition,ToolsState} from "@/domain/tools";

type Versioned={id:string;version:number};

function mergeCanonical<T extends Versioned>(stored:T[]|undefined,canonical:readonly T[]){
 const out=[...(stored||[])];
 for(const policy of canonical){
  const index=out.findIndex(item=>item.id===policy.id);
  // These policies are versioned source-controlled operating authority. A
  // stored copy may supersede them only by carrying a genuinely newer version.
  // Equal/older copies are replaced so stale DRAFT/manual variants cannot make
  // a fresh deployment lose an already-published operating Standard.
  if(index<0)out.push(policy);
  else if((out[index]?.version??0)<=policy.version)out[index]=policy;
 }
 return out;
}

/**
 * Project the source-controlled Apapacho live operating policy pack into Tools
 * truth without deleting any unrelated operator-created content. This is a
 * read-time compatibility boundary: old/fresh shared Tools documents immediately
 * see the current canonical live policies, while a future higher version in
 * persistent Tools state remains authoritative.
 */
export function withApapachoLivePolicy(value:unknown):Partial<ToolsState>{
 const stored=value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};
 return{
  ...stored,
  checklists:mergeCanonical<ChecklistTemplateDefinition>(stored.checklists,[...apapachoFrontDeskLiveChecklists,apapachoCapacityChecklist,stayoverCleanChecklistV1,stayoverCleanChecklistV2,cloudbedsTurnoverChecklistV1]),
  standards:mergeCanonical<StandardTemplateDefinition>(stored.standards,[...apapachoFrontDeskLiveStandards,apapachoCapacityStandard,stayoverCleanStandardV2,cloudbedsTurnoverStandardV1,apapachoDobCaptureStandardV1,apapachoNationalityCaptureStandardV1]),
 };
}
