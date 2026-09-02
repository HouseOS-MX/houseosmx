import {cookies} from "next/headers";
import {sessionUser,getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {bindUserToPerson,listCanonicalPeople} from "@/server/person-model";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {appendOperationalEvent} from "@/server/binding-store";
import {personRemovalMode} from "@/domain/person-removal";
import type {ToolsState} from "@/domain/tools";
export const runtime="nodejs";export const dynamic="force-dynamic";
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
export async function GET(){const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});if(!await userHasPermissionResolved(user,"USER_VIEW"))return permissionDenied("USER_VIEW");return Response.json({ok:true,people:await listCanonicalPeople()},{headers:{"cache-control":"no-store"}})}
export async function POST(request:Request){const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});if(!await userHasPermissionResolved(user,"USER_EDIT"))return permissionDenied("USER_EDIT");const body=await request.json() as {userId?:string;personId?:string};if(!body.userId||!body.personId)return Response.json({error:"userId and personId are required."},{status:400});try{const person=await bindUserToPerson(body.userId,body.personId,user.displayName);await appendOperationalEvent({propertyId:"8335835769864192",eventType:"PERSON_AUTH_BOUND",source:"HOUSE_OS",entityType:"PERSON",entityId:body.personId,personId:body.personId,actor:user.displayName,payload:{authUserId:body.userId}});return Response.json({ok:true,person});}catch(error){return Response.json({error:error instanceof Error?error.message:"Could not bind person."},{status:409})}}
export async function DELETE(request:Request){
 const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});if(!await userHasPermissionResolved(user,"USER_EDIT"))return permissionDenied("USER_EDIT");
 const body=await request.json().catch(()=>null) as {personId?:string}|null,personId=body?.personId;if(!personId)return Response.json({error:"personId is required."},{status:400});
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocument("tools"),state=(doc?.state&&typeof doc.state==="object"&&!Array.isArray(doc.state)?doc.state:{}) as Partial<ToolsState>,people=state.people||[],person=people.find(row=>row.id===personId);if(!person)return Response.json({error:"Person not found."},{status:404});
  const complete={scheduleStatus:state.scheduleStatus||"DRAFT",scheduleAssignments:state.scheduleAssignments||[],schedulePublications:state.schedulePublications||{},people,calendarEvents:state.calendarEvents||[],eventPlans:state.eventPlans||[],marketingItems:state.marketingItems||[],checklists:state.checklists||[],standards:state.standards||[],trainingPrograms:state.trainingPrograms||[],trainingProgress:state.trainingProgress||[],messageTemplates:state.messageTemplates||[],maintenanceTickets:state.maintenanceTickets||[],exportHistory:state.exportHistory||[]} satisfies ToolsState;
  const mode=personRemovalMode(complete,personId),next={...state,people:mode==="DELETE"?people.filter(row=>row.id!==personId):people.map(row=>row.id===personId?{...row,active:false}:row)};
  const saved=await saveSharedDocument("tools",next,doc?.revision||0,user.displayName);if(!saved.ok)continue;
  await appendOperationalEvent({propertyId:"8335835769864192",eventType:mode==="DELETE"?"PERSON_DIRECTORY_DELETED":"PERSON_DEACTIVATED",source:"HOUSE_OS",entityType:"PERSON",entityId:personId,personId,actor:user.displayName,payload:{name:person.name,mode}});
  return Response.json({ok:true,mode,personId,name:person.name},{headers:{"cache-control":"no-store"}});
 }
 return Response.json({error:"People state changed on another device. Try again."},{status:409});
}
