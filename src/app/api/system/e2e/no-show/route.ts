import {upsertRequirement} from "@/server/binding-store";
import type {ToolsState} from "@/domain/tools";
import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {newNoShowCaseControl,noShowSourceObservation} from "@/domain/front-desk-no-show";
import type {GuestCase,RuntimeState} from "@/domain/types";
import type {CloudbedsStay} from "@/server/cloudbeds";
import {sessionUser,getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {guestCandidates,reconcileRequirements} from "@/server/requirement-engine";

export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
async function actor(){const store=await cookies();return sessionUser(store.get(COOKIE)?.value)}
const stateFrom=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as RuntimeState:null;

export async function POST(request:Request){
 if(process.env.HOUSEOS_E2E!=="1")return Response.json({ok:false,error:"Not found."},{status:404});
 const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
 if(!await userHasPermissionResolved(user,"SYSTEM_CONFIG_EDIT"))return permissionDenied("SYSTEM_CONFIG_EDIT");
 const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,error:"Fixture body required."},{status:400});
 const row=body as Record<string,unknown>,reservationID=String(row.reservationID||"E2E-NS-1"),guestName=String(row.guestName||"No Show E2E"),operatingDate=String(row.operatingDate||"2026-09-05"),checkIn=String(row.checkIn||"2026-09-04"),checkOut=String(row.checkOut||"2026-09-06"),status=String(row.status||"no_show");
 const stay:CloudbedsStay={reservationID,guestName,guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:"E2E-U1",roomName:"E2E room",assignedRooms:[{roomID:"E2E-U1",roomName:"E2E room"}],status,checkIn,checkOut,estimatedArrivalTime:null};
 const observation=noShowSourceObservation(stay,operatingDate,new Date().toISOString());if(!observation)return Response.json({ok:false,error:"Fixture did not produce a canonical no-show observation."},{status:409});
 const caseId=`FD-AUTO-NOSHOW-${reservationID}`,control=newNoShowCaseControl(observation);
 const caseRecord:GuestCase={id:caseId,time:observation.observedAt,guest:guestName,category:"No-show",severity:"medium",detail:`Cloudbeds explicitly reports this reservation as no-show · ${control.path==="ONE_NIGHT"?"one-night booking":control.path==="MULTI_NIGHT"?`${control.nights} nights`:"reservation length unavailable"}. Governed resolution required.`,guestOwner:"Reception",opsOwner:"Reception",status:"OPEN",containment:false,reservationID,followUpStatus:"NOT_REQUIRED",guestOutcome:"UNKNOWN",noShow:control};
 for(let attempt=0;attempt<5;attempt++){
  const doc=await getSharedDocument("house"),state=stateFrom(doc?.state);if(!state)return Response.json({ok:false,error:"House state unavailable."},{status:409});
  const next={...state,guestCases:[caseRecord,...state.guestCases.filter(item=>item.id!==caseId)]};
  const saved=await saveSharedDocument("house",next,doc?.revision||0,"SYSTEM · E2E no-show source fixture");if(saved.ok){const tools=await getSharedDocument("tools");for(const legacy of guestCandidates(caseRecord,(tools?.state||{}) as Partial<ToolsState>))await upsertRequirement(legacy);await reconcileRequirements();return Response.json({ok:true,caseRecord},{status:201,headers:{"cache-control":"no-store"}})}
 }
 return Response.json({ok:false,error:"Fixture state changed concurrently."},{status:409});
}
