import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getOccurrenceEvidence,recordHouseIntervention,recordHouseObservation} from "@/server/house-physics-store";
import {HOUSE_PHYSICS_CHECKPOINTS,type HouseCheckpoint,type HouseObservationValue} from "@/domain/house-physics";
export const runtime="nodejs";export const dynamic="force-dynamic";
async function actor(){return sessionUser((await cookies()).get("houseos_session")?.value)}
const checkpoint=(value:unknown):HouseCheckpoint|undefined=>typeof value==="string"&&HOUSE_PHYSICS_CHECKPOINTS.includes(value as HouseCheckpoint)?value as HouseCheckpoint:undefined;
const value=(input:unknown):HouseObservationValue=>{
 if(!input||typeof input!=="object"||Array.isArray(input))throw new Error("An explicit observation value is required.");const row=input as Record<string,unknown>;
 if(row.kind==="UNKNOWN")return{kind:"UNKNOWN"};if(row.kind==="NUMBER"&&typeof row.number==="number"&&Number.isFinite(row.number)&&row.number>=0)return{kind:"NUMBER",number:row.number};
 if(row.kind==="CATEGORY"&&typeof row.category==="string"&&row.category.trim())return{kind:"CATEGORY",category:row.category.trim()};if(row.kind==="BOOLEAN"&&typeof row.boolean==="boolean")return{kind:"BOOLEAN",boolean:row.boolean};if(row.kind==="TEXT"&&typeof row.text==="string"&&row.text.trim())return{kind:"TEXT",text:row.text.trim()};throw new Error("Observation value is invalid.");
};
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"EVENTS_VIEW"))return permissionDenied("EVENTS_VIEW");const {id}=await params;const result=await getOccurrenceEvidence(id);if(!result)return Response.json({ok:false,error:"Event occurrence not found."},{status:404});return Response.json({ok:true,...result,authority:{canRecord:await userHasPermissionResolved(user,"EVENT_EDIT"),canIntervene:await userHasPermissionResolved(user,"EVENT_EDIT"),canSupersede:await userHasPermissionResolved(user,"EVENT_PUBLISH")}},{headers:{"cache-control":"no-store"}})}
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});const body=await request.json() as Record<string,unknown>,{id}=await params;if(body.action==="OBSERVE"){
  if(!await userHasPermissionResolved(user,"EVENT_EDIT"))return permissionDenied("EVENT_EDIT");const supersedes=typeof body.supersedesObservationId==="string"?body.supersedesObservationId:undefined;if(supersedes&&!await userHasPermissionResolved(user,"EVENT_PUBLISH"))return permissionDenied("EVENT_PUBLISH");
  try{const observation=await recordHouseObservation(user,{occurrenceId:id,checkpoint:checkpoint(body.checkpoint),scheduledCheckpointAt:typeof body.scheduledCheckpointAt==="string"?body.scheduledCheckpointAt:undefined,variableId:String(body.variableId||""),value:value(body.value),unit:typeof body.unit==="string"?body.unit:undefined,note:typeof body.note==="string"?body.note:undefined,supersedesObservationId:supersedes});return Response.json({ok:true,observation},{status:201});}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Observation was not recorded."},{status:409});}
 }
 if(body.action==="INTERVENE"){
  if(!await userHasPermissionResolved(user,"EVENT_EDIT"))return permissionDenied("EVENT_EDIT");try{const intervention=await recordHouseIntervention(user,{occurrenceId:id,checkpoint:checkpoint(body.checkpoint),conditionObserved:String(body.conditionObserved||""),actionPerformed:String(body.actionPerformed||""),intendedEffect:String(body.intendedEffect||""),verificationDueAt:typeof body.verificationDueAt==="string"?body.verificationDueAt:undefined,verificationCheckpoint:checkpoint(body.verificationCheckpoint),relatedObservationIds:Array.isArray(body.relatedObservationIds)?body.relatedObservationIds.filter((item):item is string=>typeof item==="string"):[]});return Response.json({ok:true,intervention},{status:201});}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Intervention was not recorded."},{status:409});}
 }
 return Response.json({ok:false,error:"Unsupported evidence action."},{status:400});
}
