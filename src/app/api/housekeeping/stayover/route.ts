import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {hasPermission} from "@/config/access/permissions";
import type {TurnoverDefectClass,TurnoverDefectImpact} from "@/domain/housekeeping-defects";
import type {StayoverDisposition} from "@/domain/w35-condition";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {activeW35Requirements,currentStayoverSources,openManualStayoverRequirement,recordStayoverDisposition,reportStayoverDefect,resumeStayoverRequirement,submitStayoverCondition,verifyStayoverCondition} from "@/server/w35-condition-service";

export const runtime="nodejs";export const dynamic="force-dynamic";
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
async function access(){const user=await actor();if(!user)return{user:null,profile:null};return{user,profile:await resolvedAccessProfileForUser(user)}}
const dispositions=new Set<StayoverDisposition>(["SERVICE_DECLINED","DND","LIMITED_BY_GUEST_BELONGINGS"]);
const defectClasses=new Set<TurnoverDefectClass>(["SAFETY","SECURITY","SANITATION","ELECTRICAL","SIGNIFICANT_LEAK","ESSENTIAL_FUNCTION","OTHER_BLOCKING","COSMETIC","OTHER_NON_BLOCKING"]);

export async function GET(){
 const {user,profile}=await access();if(!user)return Response.json({error:"Authentication required."},{status:401});if(!profile||!hasPermission(profile,"HOUSEKEEPING_VIEW"))return Response.json({error:"Housekeeping access required."},{status:403});
 try{
  const [requirements,snapshot]=await Promise.all([activeW35Requirements(),currentStayoverSources()]);
  return Response.json({ok:true,requirements:requirements.filter(row=>row.policy.standardId==="std-stayover-clean"),stayovers:snapshot.sources,date:snapshot.date,source:{status:snapshot.sync.freshness,syncedAt:snapshot.sync.syncedAt,ageMs:snapshot.sync.ageMs,staleReason:snapshot.sync.staleReason||null}},{headers:{"cache-control":"no-store"}});
 }catch(error){return Response.json({ok:false,source:{status:"UNAVAILABLE"},error:error instanceof Error?error.message:"Stayover source unavailable."},{status:503,headers:{"cache-control":"no-store"}})}
}

async function postHandler(request:Request){
 const {user,profile}=await access();if(!user)return Response.json({error:"Authentication required."},{status:401});if(!profile)return Response.json({error:"Access profile unavailable."},{status:403});
 if(!hasPermission(profile,"CLEANING_UPDATE")&&!hasPermission(profile,"CLEANING_SUBMIT")&&!hasPermission(profile,"MAINTENANCE_CREATE"))return Response.json({error:"Cleaning or Maintenance action authority required."},{status:403});
 const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({error:"Stayover action body is required."},{status:400});const row=body as Record<string,unknown>;const action=String(row.action||"");
 try{
  if(action==="OPEN"){
   if(!hasPermission(profile,"CLEANING_UPDATE"))return Response.json({error:"Cleaning update authority required."},{status:403});
   const result=await openManualStayoverRequirement({sourceRef:String(row.sourceRef||""),actor:{id:user.id,name:user.displayName}});return Response.json({ok:true,...result},{headers:{"cache-control":"no-store"}});
  }
  if(action==="DISPOSITION"){
   if(!hasPermission(profile,"CLEANING_UPDATE"))return Response.json({error:"Cleaning update authority required."},{status:403});
   const disposition=String(row.disposition||"") as StayoverDisposition;if(!dispositions.has(disposition))return Response.json({error:"Recognized disposition required."},{status:400});
   const requirement=await recordStayoverDisposition({requirementId:String(row.requirementId||""),disposition,note:String(row.note||""),actor:{id:user.id,name:user.displayName}});return Response.json({ok:true,requirement,countsAsStaffFailure:false},{headers:{"cache-control":"no-store"}});
  }
  if(action==="RESUME"){
   if(!hasPermission(profile,"CLEANING_UPDATE"))return Response.json({error:"Cleaning update authority required."},{status:403});
   const requirement=await resumeStayoverRequirement({requirementId:String(row.requirementId||""),note:String(row.note||""),actor:{id:user.id,name:user.displayName}});return Response.json({ok:true,requirement},{headers:{"cache-control":"no-store"}});
  }
  if(action==="REPORT_DEFECT"){
   if(!hasPermission(profile,"CLEANING_UPDATE")&&!hasPermission(profile,"MAINTENANCE_CREATE"))return Response.json({error:"Cleaning update or Maintenance creation authority required."},{status:403});
   const impact=String(row.impact||"") as TurnoverDefectImpact;const problemClass=String(row.problemClass||"") as TurnoverDefectClass;
   if(!["BLOCKING","NON_BLOCKING"].includes(impact)||!defectClasses.has(problemClass))return Response.json({error:"Recognized defect impact and class are required."},{status:400});
   const result=await reportStayoverDefect({requirementId:String(row.requirementId||""),impact,problemClass,detail:String(row.detail||""),actor:{id:user.id,name:user.displayName}});return Response.json({ok:true,...result},{headers:{"cache-control":"no-store"}});
  }
  if(action==="SUBMIT"){
   if(!hasPermission(profile,"CLEANING_UPDATE"))return Response.json({error:"Cleaning update authority required."},{status:403});
   const requirement=await submitStayoverCondition({requirementId:String(row.requirementId||""),note:String(row.note||""),actor:{id:user.id,name:user.displayName}});return Response.json({ok:true,requirement},{headers:{"cache-control":"no-store"}});
  }
  if(action==="VERIFY"){
   if(!hasPermission(profile,"CLEANING_SUBMIT"))return Response.json({error:"Cleaning submit authority required."},{status:403});
   const requirement=await verifyStayoverCondition({requirementId:String(row.requirementId||""),note:String(row.note||""),actor:{id:user.id,name:user.displayName}});return Response.json({ok:true,requirement},{headers:{"cache-control":"no-store"}});
  }
  return Response.json({error:"Recognized action required: OPEN, DISPOSITION, RESUME, REPORT_DEFECT, SUBMIT or VERIFY."},{status:400});
 }catch(error){return Response.json({error:error instanceof Error?error.message:"Stayover action failed."},{status:409})}
}

export const POST=withHumanAttribution(postHandler);
