import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {hasPermission,hasPropertyAccess,type Permission} from "@/config/access/permissions";
import {getSharedDocument,sessionUser} from "@/server/house-store";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {canonicalPersonForUser} from "@/server/person-model";
import {commitToolsCommand} from "@/server/tools-command-commit";
import {applyToolsAuthoritativeFields} from "@/server/tools-authoritative-fields";
import {authorizeToolsWrite} from "@/server/tools-write-policy";
import {assignMaintenanceTicket,validateMaintenanceAssignment,maintenanceCanSubmit} from "@/domain/maintenance-assignment";
import type {MaintenanceTicket,MaintenanceStatus,ToolsState} from "@/domain/tools";

export const runtime="nodejs";
const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const text=(value:unknown)=>typeof value==="string"?value.trim():"";
const transitions:Record<MaintenanceStatus,MaintenanceStatus[]>={OPEN:["DIAGNOSING"],DIAGNOSING:[],ASSIGNED:["SUBMITTED","DIAGNOSING"],SUBMITTED:["VERIFIED","DIAGNOSING"],VERIFIED:["CLOSED","DIAGNOSING"],CLOSED:["DIAGNOSING"]};

/** Staff send a bounded command, never an editable copy of the Tools document. */
export async function POST(request:Request){
 const user=await sessionUser((await cookies()).get("houseos_session")?.value);if(!user)return Response.json({error:"Authentication required."},{status:401});
 const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,propertyId))return Response.json({error:"Property access required."},{status:403});
 const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({error:"Maintenance command required."},{status:400});
 const action=text(body.action),status=text(body.status) as MaintenanceStatus;
 const permission:Permission|null=action==="CREATE"?"MAINTENANCE_CREATE":action==="ASSIGN"?"MAINTENANCE_ASSIGN":action==="EVIDENCE"?"MAINTENANCE_EVIDENCE_ADD":action==="STATUS"?status==="SUBMITTED"?"MAINTENANCE_COMPLETE":status==="VERIFIED"||status==="CLOSED"?"MAINTENANCE_VERIFY":"MAINTENANCE_UPDATE":null;
 if(!permission)return Response.json({error:"Unknown Maintenance action."},{status:400});
 if(!hasPermission(profile,permission))return Response.json({error:`Permission required: ${permission}.`},{status:403});
 const document=await getSharedDocument("tools"),state=(document?.state||{}) as Partial<ToolsState>,tickets=state.maintenanceTickets||[],before=tickets.find(row=>row.id===body.ticketId),at=new Date().toISOString();
 if(action!=="CREATE"&&(!before||!isDeepStrictEqual(JSON.parse(JSON.stringify(before)),body.expectedTicket)))return Response.json({error:"This ticket changed. Refresh and review before saving."},{status:409});
 if(before?.assignedPersonId&&action!=="ASSIGN"&&!(action==="STATUS"&&(status==="VERIFIED"||status==="CLOSED"))&&!hasPermission(profile,"MAINTENANCE_ASSIGN")){
  const person=await canonicalPersonForUser(user.id);if(person?.id!==before.assignedPersonId)return Response.json({error:"This ticket is assigned to another person."},{status:403});
 }
 let next:MaintenanceTicket;
 try{
  if(action==="CREATE"){
   const input=body.input||{},severity=text(input.severity);if(!["PREVENTIVE","NORMAL","URGENT","CRITICAL"].includes(severity)||text(input.title).length<3||text(input.detail).length<12||!text(input.area))throw new Error("Title, observable facts, location and valid severity are required.");
   next={id:`MT-${randomUUID()}`,title:text(input.title),detail:text(input.detail),area:text(input.area),assetId:text(input.assetId)||undefined,problemClass:text(input.problemClass)||"Observed defect",severity:severity as MaintenanceTicket["severity"],owner:"Maintenance",status:"OPEN",reportedAt:at,due:severity==="CRITICAL"?"Immediate":severity==="URGENT"?"Same day":severity==="NORMAL"?"Within 3 days":"Scheduled",evidence:[]};
  }else if(action==="ASSIGN"){
   if(before!.status!=="DIAGNOSING"&&before!.status!=="ASSIGNED")throw new Error("Start diagnosis before assigning work.");
   const input={personId:text(body.input?.personId),requiredOutcome:text(body.input?.requiredOutcome),due:text(body.input?.due)},validation=validateMaintenanceAssignment(state.people||[],input);if(!validation.ok)throw new Error(validation.error);
   next=assignMaintenanceTicket(before!,validation.person,input,at);
  }else if(action==="EVIDENCE"){
   const evidence=text(body.evidence);if(!evidence||before!.status==="CLOSED")throw new Error("Evidence requires an open ticket and a recorded observation.");
   next={...before!,evidence:[...before!.evidence,evidence]};
  }else{
   if(!transitions[before!.status]?.includes(status))throw new Error("That Maintenance transition is not available from the current state.");
   if(status==="SUBMITTED"&&!maintenanceCanSubmit(before!))throw new Error("Named assignment, outcome and dated commitment are required before submission.");
   next={...before!,status,verification:status==="VERIFIED"?text(body.verification):before!.verification};
  }
  const candidate={...state,maintenanceTickets:before?tickets.map(row=>row.id===before.id?next:row):[next,...tickets]};
  const denied=authorizeToolsWrite(state,{maintenanceTickets:candidate.maintenanceTickets},profile);if(denied)return Response.json({error:denied},{status:403});
  const stamped=applyToolsAuthoritativeFields(state,candidate,user.id,user.displayName,at);
  const result=await commitToolsCommand(document,stamped,user,`MAINTENANCE_${action}`,next.id);
  if(!result.ok)return Response.json({error:"Maintenance changed before the save completed. Refresh and review."},{status:409});
  return Response.json({ok:true,ticket:stamped.maintenanceTickets!.find(row=>row.id===next.id)},{headers:{"cache-control":"no-store"}});
 }catch(error){return Response.json({error:error instanceof Error?error.message:"Maintenance command failed."},{status:409});}
}
