import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import type {BathroomFailureClass} from "@/domain/w35-condition";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {reportBathroomFailure,verifyBathroomCondition} from "@/server/w35-condition-service";
import {readBathroomConditions,linkBathroomRequest,BathroomFollowupError} from '@/server/bathroom-condition-followup';

export const runtime="nodejs";export const dynamic="force-dynamic";
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
async function access(){const user=await actor();if(!user)return{user:null,profile:null};return{user,profile:await resolvedAccessProfileForUser(user)}}
const failureClasses=new Set<BathroomFailureClass>(["CLEANLINESS","SUPPLIES","FLOOR_CONDITION","ODOR","SANITATION_HAZARD","DRAINAGE","WATER_SUPPLY","ACTIVE_LEAK","FIXTURE_FUNCTION","ELECTRICAL_SAFETY","LOCK_SECURITY","LIGHTING","VENTILATION","COSMETIC"]);

export async function GET(request?:Request){const {user,profile}=await access();if(!user)return Response.json({error:"Authentication required."},{status:401});if(!profile||!hasPermission(profile,"HOUSEKEEPING_VIEW"))return Response.json({error:"Housekeeping access required."},{status:403});try{const selected=request?new URL(request.url).searchParams.get('report')||undefined:undefined;return Response.json(await readBathroomConditions(profile,user.id,selected),{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({error:error instanceof Error?error.message:"Bathroom condition unavailable."},{status:error instanceof BathroomFollowupError?error.status:503})}}

async function postHandler(request:Request){
 const {user,profile}=await access();if(!user)return Response.json({error:"Authentication required."},{status:401});
 if(!profile||!hasPropertyAccess(profile,'8335835769864192'))return Response.json({error:"Matching property access required."},{status:403});
 const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({error:"Condition action body is required."},{status:400});const row=body as Record<string,unknown>;const action=String(row.action||"");
 try{
  if(action==='LINK_REQUEST'){
   const result=await linkBathroomRequest({requirementId:String(row.requirementId||''),requestId:String(row.requestId||'').trim(),profile,actor:{id:user.id,name:user.displayName}});return Response.json({ok:true,...result},{headers:{'cache-control':'no-store'}});
  }
  if(action==="REPORT_FAILURE"){
   if(!hasPermission(profile,"CLEANING_UPDATE")&&!hasPermission(profile,"MAINTENANCE_CREATE")&&!hasPermission(profile,"GUEST_ISSUE_LOG"))return Response.json({error:"Condition reporting authority required."},{status:403});
   const problemClass=String(row.problemClass||"") as BathroomFailureClass;if(!failureClasses.has(problemClass))return Response.json({error:"A recognized bathroom failure class is required."},{status:400});
   const result=await reportBathroomFailure({observationId:typeof row.observationId==="string"?row.observationId:undefined,location:String(row.location||""),roomId:typeof row.roomId==="string"?row.roomId:undefined,problemClass,detail:String(row.detail||""),actor:{id:user.id,name:user.displayName}});return Response.json({ok:true,...result},{headers:{"cache-control":"no-store"}});
  }
  if(action==="VERIFY"){
   if(!hasPermission(profile,"CLEANING_SUBMIT"))return Response.json({error:"Cleaning verification authority required."},{status:403});
   const requirement=await verifyBathroomCondition({requirementId:String(row.requirementId||""),note:String(row.note||""),actor:{id:user.id,name:user.displayName}});return Response.json({ok:true,requirement},{headers:{"cache-control":"no-store"}});
  }
  return Response.json({error:"Recognized action required: REPORT_FAILURE, LINK_REQUEST or VERIFY."},{status:400});
 }catch(error){return Response.json({error:error instanceof Error?error.message:"Bathroom condition action failed."},{status:error instanceof BathroomFollowupError?error.status:409})}
}

export const POST=withHumanAttribution(postHandler);
