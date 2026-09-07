import {authorizeApi} from "@/server/api-authorization";
import {hasPermission,type Permission} from "@/config/access/permissions";
import {getSharedDocument} from "@/server/house-store";
import {canonicalPersonForUser} from "@/server/person-model";
import {commitToolsCommand} from "@/server/tools-command-commit";
import {maintenanceCommitment} from "@/domain/maintenance-evidence";
import type {ToolsState} from "@/domain/tools";
import type {RuntimeState} from "@/domain/types";

export const runtime="nodejs";export const dynamic="force-dynamic";
const departments:Record<string,Permission>={"Bar":"BAR_VIEW","Cleaning":"HOUSEKEEPING_VIEW","Front Desk":"FRONT_DESK_VIEW","Night":"FRONT_DESK_VIEW","Maintenance":"MAINTENANCE_VIEW"};
const deadline=(date:string,start:string,daysBefore=0)=>{const value=new Date(`${date}T12:00:00Z`);if(!Number.isFinite(value.getTime()))return null;value.setUTCDate(value.getUTCDate()-daysBefore);return maintenanceCommitment(`${value.toISOString().slice(0,10)}T${start}`)||null;};
export type DepartmentWorkItem={id:string;kind:"EVENT_PLAN"|"MAINTENANCE"|"BAR_ISSUE";title:string;outcome:string;owner:string;deadline:string|null;status:string;note:string;canExecute:boolean;eventId?:string;planId?:string;workId?:string;canResolve?:boolean};
export async function GET(request:Request){
 const department=new URL(request.url).searchParams.get("department")||"",permission=departments[department];if(!permission)return Response.json({error:"Unknown department."},{status:400});
 const access=await authorizeApi([permission]);if(access.response)return access.response;
 const [document,houseDocument,person]=await Promise.all([getSharedDocument("tools"),getSharedDocument("house"),canonicalPersonForUser(access.user.id)]);
 const tools=document?.state as Partial<ToolsState>|undefined,house=houseDocument?.state as Partial<RuntimeState>|undefined;if(!tools||!house)return Response.json({error:"Department work sources are unavailable."},{status:503});
 const canManage=hasPermission(access.profile,"RESPONSIBLE_PERSON_SET")||department==="Bar"&&hasPermission(access.profile,"BAR_TEAM_MANAGE")||department==="Cleaning"&&hasPermission(access.profile,"HOUSEKEEPING_ASSIGN");
 const items:DepartmentWorkItem[]=[];
 for(const plan of tools.eventPlans||[]){const event=tools.calendarEvents?.find(row=>row.id===plan.eventId);if(!event||event.status!=="PUBLISHED"||plan.status!=="PUBLISHED")continue;
  for(const row of plan.departmentWork||[]){if(row.department!==department&&row.department!=="All")continue;items.push({id:row.id,kind:"EVENT_PLAN",title:event.title,outcome:row.task,owner:row.owner||"Owner not assigned",deadline:deadline(event.date,event.start,row.daysBefore),status:row.status,note:row.note||"Published plan work; completion is not independent inspection.",eventId:event.id,planId:plan.id,workId:row.id,canExecute:hasPermission(access.profile,"SHIFT_EXECUTION")&&(canManage||Boolean(person?.active&&row.ownerPersonId===person.id))});}
 }
 for(const ticket of tools.maintenanceTickets||[]){if(ticket.status==="CLOSED")continue;if(!(department==="Maintenance"||department==="Bar"&&/bar/i.test(ticket.area)||department==="Cleaning"&&/bathroom|cleaning/i.test(ticket.area)))continue;items.push({id:ticket.id,kind:"MAINTENANCE",title:ticket.title,outcome:ticket.requiredOutcome||ticket.detail,owner:ticket.assignedPersonName||ticket.owner,deadline:maintenanceCommitment(ticket.assignmentDue)||null,status:ticket.status,note:`${ticket.severity} · ${ticket.area}`,canExecute:false});}
 if(department==="Bar")for(const issue of house.exceptions||[]){if(!issue.sourceRef.startsWith("bar-issue:")||issue.status==="RESOLVED")continue;items.push({id:issue.id,kind:"BAR_ISSUE",title:issue.title,outcome:issue.outcome,owner:issue.owner,deadline:issue.deadline||null,status:issue.status,note:issue.detail,canExecute:false,canResolve:hasPermission(access.profile,"BAR_TEAM_MANAGE")&&(!issue.sourceRef.startsWith("bar-issue:SAFETY:")||hasPermission(access.profile,"RESPONSIBLE_PERSON_SET"))});}
 return Response.json({ok:true,department,items,asOf:new Date().toISOString()},{headers:{"cache-control":"no-store"}});
}
export async function PATCH(request:Request){
 const body=await request.json().catch(()=>null),permission=departments[body?.department];if(!permission)return Response.json({error:"Unknown department."},{status:400});
 const access=await authorizeApi([permission]);if(access.response)return access.response;
 if(!hasPermission(access.profile,"SHIFT_EXECUTION"))return Response.json({error:"Shift execution permission is required."},{status:403});
 if(!["OPEN","BLOCKED","DONE"].includes(body.status)||!["OPEN","BLOCKED","DONE"].includes(body.expectedStatus))return Response.json({error:"A work status and its expected current status are required."},{status:400});
 const person=await canonicalPersonForUser(access.user.id);
 for(let attempt=0;attempt<4;attempt++){
  const document=await getSharedDocument("tools"),tools=document?.state as ToolsState|undefined,plan=tools?.eventPlans?.find(row=>row.id===body.planId),event=tools?.calendarEvents.find(row=>row.id===plan?.eventId),work=plan?.departmentWork?.find(row=>row.id===body.workId);
  if(!tools||!plan||!event||!work||plan.status!=="PUBLISHED"||event.status!=="PUBLISHED")return Response.json({error:"Published event work not found."},{status:404});
  if(work.department!==body.department&&work.department!=="All")return Response.json({error:"This work belongs to another department."},{status:403});
  const manager=hasPermission(access.profile,"RESPONSIBLE_PERSON_SET")||body.department==="Bar"&&hasPermission(access.profile,"BAR_TEAM_MANAGE")||body.department==="Cleaning"&&hasPermission(access.profile,"HOUSEKEEPING_ASSIGN");
  if(!manager&&(!person?.active||work.ownerPersonId!==person.id))return Response.json({error:"Only the named owner or department lead may record this work."},{status:403});
  if(work.status!==body.expectedStatus)return Response.json({error:"Work changed on another device. Refresh before recording another status."},{status:409});
  const saved=await commitToolsCommand(document,{...tools,eventPlans:tools.eventPlans.map(row=>row.id===plan.id?{...row,departmentWork:row.departmentWork!.map(item=>item.id===work.id?{...item,status:body.status}:item)}:row)},access.user,"EVENT_DEPARTMENT_WORK_RECORDED",event.id,{planId:plan.id,workId:work.id,department:work.department,previousStatus:work.status,status:body.status});
  if(saved.ok)return Response.json({ok:true,status:body.status},{headers:{"cache-control":"no-store"}});
 }
 return Response.json({error:"Work changed on another device. Try again."},{status:409});
}
