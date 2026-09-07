import {randomUUID} from "node:crypto";
import {authorizeApi,deployedPropertyId} from "@/server/api-authorization";
import {hasPermission,type Permission} from "@/config/access/permissions";
import {getSharedDocument} from "@/server/house-store";
import {listRequirements} from "@/server/binding-store";
import {readOperatingMode} from "@/server/operating-mode";
import {listRequirementLifecycleControls} from "@/server/requirement-lifecycle-store";
import {applyRequirementLifecycle} from "@/domain/requirement-lifecycle";
import {buildOperationalReport,operationalReportCsv} from "@/domain/operational-report";
import {commitToolsCommand} from "@/server/tools-command-commit";
import type {ReportType,ToolsState} from "@/domain/tools";
import type {RuntimeState} from "@/domain/types";

export const runtime="nodejs";export const dynamic="force-dynamic";
const permissions:Partial<Record<ReportType,Permission>>={DAILY_HOUSE:"REPORT_OPERATIONS_VIEW",WEEKLY_HOUSE:"REPORT_OPERATIONS_VIEW",EVENT:"REPORT_EVENT_VIEW",STAFFING:"SCHEDULE_PROPERTY_VIEW",GUEST_CARE:"REPORT_GUEST_VIEW",MONEY:"MONEY_CONTROL",STANDARDS:"STANDARDS_VIEW",LEARNING:"REPORT_OPERATIONS_VIEW"};
const object=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value:null;
async function run(request:Request,exporting:boolean){
 const body=exporting?await request.json().catch(()=>null):null;
 const reportType=(exporting?body?.reportType:new URL(request.url).searchParams.get("reportType")) as ReportType;
 const permission=permissions[reportType];if(!permission)return Response.json({error:"Select a supported operational report."},{status:400});
 const access=await authorizeApi([permission]);if(access.response)return access.response;
 if(exporting&&!hasPermission(access.profile,"REPORT_EXPORT"))return Response.json({error:"Report export permission required."},{status:403});
 if(exporting&&body?.format!=="CSV"&&body?.format!=="JSON")return Response.json({error:"Use CSV or JSON."},{status:400});
 const [houseResult,toolsResult,requirementsResult,modeResult,controlsResult]=await Promise.allSettled([getSharedDocument("house"),getSharedDocument("tools"),listRequirements({propertyId:deployedPropertyId(),activeOnly:false,limit:1000}),readOperatingMode(),listRequirementLifecycleControls()]);
 let house=houseResult.status==="fulfilled"?object(houseResult.value?.state) as Partial<RuntimeState>|null:null;
 const tools=toolsResult.status==="fulfilled"?object(toolsResult.value?.state) as Partial<ToolsState>|null:null;
 let requirements=requirementsResult.status==="fulfilled"?requirementsResult.value:null;
 if(requirements&&controlsResult.status==="fulfilled")requirements=requirements.map(row=>applyRequirementLifecycle(row,controlsResult.value[row.id]));
 const guestAccess=hasPermission(access.profile,"GUEST_VIEW")||hasPermission(access.profile,"REPORT_GUEST_VIEW");
 if(!guestAccess){if(house)house={...house,guestCases:[]};if(requirements)requirements=requirements.map(row=>["GUEST","CLOUDBEDS"].includes(row.source)?{...row,observation:"Guest-linked work (details restricted)",requiredOutcome:"Guest detail permission required",evidenceIds:[],verification:row.verification?{...row.verification,reason:undefined}:undefined}:row);}
 const report=buildOperationalReport({reportType,house,tools,requirements,mode:modeResult.status==="fulfilled"?modeResult.value.state.mode:"UNKNOWN",generatedAt:new Date().toISOString()});
 if(controlsResult.status==="rejected"){report.sources.push({name:"Ownership and handover controls",status:"UNAVAILABLE",detail:"Current transfer and deadline changes could not be loaded."});report.attention.unshift("Ownership controls unavailable; current assignments may be incomplete.");report.summary["Report status"]="INCOMPLETE";}
 if(exporting){
  let committed=false;
  for(let attempt=0;attempt<4;attempt++){
   const document=await getSharedDocument("tools"),current=object(document?.state) as Partial<ToolsState>|null;if(!current)return Response.json({error:"Cannot record the export receipt while Tools storage is unavailable."},{status:503});
   const entry={id:randomUUID(),reportType,period:report.operatingDate,format:body.format,generatedAt:report.generatedAt,generatedBy:access.user.displayName,dataStatus:`${report.mode} · ${report.scope}`};
   const result=await commitToolsCommand(document,{...current,exportHistory:[entry,...(current.exportHistory||[])].slice(0,100)},access.user,"OPERATIONAL_REPORT_EXPORTED",entry.id,{reportType,format:body.format,generatedAt:report.generatedAt});
   if(result.ok){committed=true;break;}
  }
  if(!committed)return Response.json({error:"The export receipt conflicted with another save. Try again."},{status:409});
 }
 return Response.json({ok:true,report,...(exporting?{csv:body.format==="CSV"?operationalReportCsv(report):undefined}:{}),canExport:hasPermission(access.profile,"REPORT_EXPORT")},{headers:{"cache-control":"no-store"}});
}
export async function GET(request:Request){return run(request,false);}
export async function POST(request:Request){return run(request,true);}
