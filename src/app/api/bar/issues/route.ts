import {randomUUID} from "node:crypto";
import {authorizeApi,deployedPropertyId} from "@/server/api-authorization";
import {hasPermission} from "@/config/access/permissions";
import {getSharedDocument,saveSharedDocuments} from "@/server/house-store";
import {createGuestCase} from "@/server/guest-case-service";
import {commitToolsCommand} from "@/server/tools-command-commit";
import {canonicalPersonForUser} from "@/server/person-model";
import {getRequirementByKey} from "@/server/binding-store";
import {requirementKey,type Requirement} from "@/domain/requirement";
import {maintenanceCommitment} from "@/domain/maintenance-evidence";
import type {MaintenanceTicket,ToolsState} from "@/domain/tools";
import type {OperationalException,RuntimeState} from "@/domain/types";

export const runtime="nodejs";export const dynamic="force-dynamic";
const text=(value:unknown)=>typeof value==="string"?value.trim():"";
export async function POST(request:Request){
 const access=await authorizeApi(["BAR_ISSUE_LOG"]);if(access.response)return access.response;
 const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({error:"Issue details are required."},{status:400});
 const kind=text(body.kind),detail=text(body.detail),title=text(body.title),location=text(body.location)||"Bar",severity=text(body.severity)||"MEDIUM",action=text(body.action)||"CREATE";
 try{
  if(action==="RESOLVE"){
   if(!hasPermission(access.profile,"BAR_TEAM_MANAGE"))return Response.json({error:"Bar management permission is required to resolve an issue."},{status:403});
   if(detail.length<12)return Response.json({error:"Record the specific checks and resolution result."},{status:400});
   for(let attempt=0;attempt<4;attempt++){
    const doc=await getSharedDocument("house"),state=doc?.state as RuntimeState|undefined,issue=state?.exceptions?.find(row=>row.id===body.id&&row.sourceRef.startsWith("bar-issue:"));if(!state||!issue)return Response.json({error:"Bar issue not found."},{status:404});
    if(issue.sourceRef.startsWith("bar-issue:SAFETY:")&&!hasPermission(access.profile,"RESPONSIBLE_PERSON_SET"))return Response.json({error:"Management authority is required to resolve a safety issue."},{status:403});
    if(issue.status==="RESOLVED")return Response.json({ok:true,id:issue.id,status:"RESOLVED"});
    const key=requirementKey({propertyId:deployedPropertyId(),source:"EXCEPTION",sourceRef:issue.id,subjectType:"HOUSE",subjectId:issue.sourceRef}),requirement=await getRequirementByKey(key),at=new Date().toISOString();
    const saved=await saveSharedDocuments([{scope:"house",expectedRevision:doc!.revision,state:{...state,exceptions:state.exceptions.map(row=>row.id===issue.id?{...row,status:"RESOLVED",resolvedAt:at,decision:detail}:row)}}],access.user.displayName,[{propertyId:deployedPropertyId(),eventType:"BAR_ISSUE_RESOLVED",source:"HOUSE_OS",entityType:"EXCEPTION",entityId:issue.id,actor:access.user.displayName,requirementId:requirement?.id,payload:{actorId:access.user.id,result:detail}}],requirement?[{key,expected:requirement,state:{...requirement,status:"VERIFIED",satisfiedAt:at,updatedAt:at,verification:{result:"VERIFIED",verifiedAt:at,verifiedBy:access.user.displayName,reason:detail}}}]:[]);
    if(saved.ok)return Response.json({ok:true,id:issue.id,status:"RESOLVED"});
   }
   throw new Error("The issue changed on another device. Try again.");
  }
  if(action!=="CREATE"||!["GUEST","MAINTENANCE","STOCK","SAFETY"].includes(kind)||title.length<3||detail.length<8||title.length>200||detail.length>4000||!["LOW","MEDIUM","HIGH","CRITICAL"].includes(severity))return Response.json({error:"Choose an issue type and severity, and enter a title and observable details."},{status:400});
  if(kind==="GUEST"){
   const result=await createGuestCase({guest:text(body.guest),reservationID:text(body.reservationID),category:"Bar guest issue",severity:severity.toLowerCase() as "low"|"medium"|"high"|"critical",detail:`${title}: ${detail}`,immediateAction:text(body.immediateAction),guestOwner:"Front Desk",opsOwner:"Bar",location},access.user);
   return Response.json({ok:true,id:result.id,status:result.status,message:"Guest Care case saved for Front Desk follow-up.",projectionWarning:"projectionWarning" in result?result.projectionWarning:undefined},{headers:{"cache-control":"no-store"}});
  }
  if(kind==="MAINTENANCE"){
   const ticket:MaintenanceTicket={id:`MT-${randomUUID()}`,title,area:location,problemClass:"Bar equipment / facility",severity:severity==="CRITICAL"?"CRITICAL":severity==="HIGH"?"URGENT":"NORMAL",owner:"Maintenance",status:"OPEN",reportedAt:new Date().toISOString(),due:severity==="CRITICAL"?"Immediate":severity==="HIGH"?"Same day":"Needs a dated assignment",detail,evidence:[],discoveredBy:access.user.displayName};
   for(let attempt=0;attempt<4;attempt++){const doc=await getSharedDocument("tools"),tools=doc?.state as ToolsState|undefined;if(!tools)throw new Error("Maintenance storage unavailable.");const result=await commitToolsCommand(doc,{...tools,maintenanceTickets:[ticket,...(tools.maintenanceTickets||[])]},access.user,"BAR_MAINTENANCE_REPORTED",ticket.id,{area:location,severity:ticket.severity});if(result.ok)return Response.json({ok:true,id:ticket.id,status:"OPEN",message:"Maintenance ticket saved for named assignment."},{headers:{"cache-control":"no-store"}});}
   throw new Error("Maintenance changed on another device. Try again.");
  }
  const deadline=maintenanceCommitment(text(body.deadline));if(!deadline)return Response.json({error:"Choose a dated follow-up commitment in Mexico City."},{status:400});
  const outcome=text(body.outcome);if(outcome.length<8)return Response.json({error:"Describe the required follow-up outcome."},{status:400});
  const person=await canonicalPersonForUser(access.user.id),id=`BAR-${randomUUID()}`,sourceRef=`bar-issue:${kind}:${id}`,at=new Date().toISOString();
  const issue:OperationalException={id,kind:"STANDARD",title:`Bar ${kind.toLowerCase()} · ${title}`,detail:`${location}: ${detail}`,sourceRef,owner:kind==="SAFETY"?"Management":"Bar",outcome,deadline,severity:severity as OperationalException["severity"],status:"OPEN",createdAt:at};
  const key=requirementKey({propertyId:deployedPropertyId(),source:"EXCEPTION",sourceRef:id,subjectType:"HOUSE",subjectId:sourceRef});
  const requirement:Requirement={id:randomUUID(),key,propertyId:deployedPropertyId(),source:"EXCEPTION",sourceRef:id,subjectType:"HOUSE",subjectId:sourceRef,observation:`${issue.title} · ${issue.detail}`,requiredOutcome:outcome,priority:severity==="CRITICAL"?"CRITICAL":severity==="HIGH"?"HIGH":severity==="LOW"?"LOW":"NORMAL",status:"OPEN",ownerFunction:issue.owner,assignedPersonId:kind==="STOCK"&&person?.operational&&person.active?person.id:undefined,deadline,policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"SOURCE",independentVerification:false,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:at,updatedAt:at};
  for(let attempt=0;attempt<4;attempt++){
   const doc=await getSharedDocument("house"),state=doc?.state as RuntimeState|undefined;if(!state)throw new Error("House operating state unavailable.");
   const result=await saveSharedDocuments([{scope:"house",expectedRevision:doc!.revision,state:{...state,exceptions:[issue,...(state.exceptions||[])]}}],access.user.displayName,[{propertyId:deployedPropertyId(),eventType:"BAR_ISSUE_CREATED",source:"HOUSE_OS",entityType:"EXCEPTION",entityId:id,requirementId:requirement.id,actor:access.user.displayName,payload:{actorId:access.user.id,kind,severity,outcome,deadline}}],[{key,expected:null,state:requirement}]);
   if(result.ok)return Response.json({ok:true,id,requirementId:requirement.id,status:"OPEN",message:kind==="SAFETY"?"Safety issue saved for management follow-up.":"Stock issue and follow-up requirement saved."},{headers:{"cache-control":"no-store"}});
  }
  throw new Error("House work changed on another device. Try again.");
 }catch(error){return Response.json({error:error instanceof Error?error.message:"Issue was not saved."},{status:409});}
}
