import {randomUUID} from "node:crypto";
import {updatePersonProfile} from "@/domain/person-profile";
import {commitToolsCommand} from "@/server/tools-command-commit";
import {cookies} from "next/headers";
import {sessionUser,getSharedDocument,listAllUsers,saveSharedDocument} from "@/server/house-store";
import {bindUserToPerson,listCanonicalPeople} from "@/server/person-model";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {appendOperationalEvent} from "@/server/binding-store";
import {hasPropertyAccess} from "@/config/access/permissions";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import type {RosterPerson,ToolFunction,ToolsState} from "@/domain/tools";
export const runtime="nodejs";export const dynamic="force-dynamic";
const FUNCTIONS:ToolFunction[]=["Front Desk","Cleaning","Bar","Maintenance","Management","Activities","Night"];
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
const stateOf=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};
const nextPermanentCode=(people:RosterPerson[],retired:string[],authCodes:string[])=>{const numbers=[...people.map(row=>row.userCode),...retired,...authCodes].filter((value):value is string=>Boolean(value)&&/^\d{2}$/.test(value!)).map(Number).filter(value=>value>0&&value<=99);const next=(numbers.length?Math.max(...numbers):0)+1;if(next>99)return null;return String(next).padStart(2,"0")};
export async function GET(){const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});if(!await userHasPermissionResolved(user,"USER_VIEW"))return permissionDenied("USER_VIEW");const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192"))return Response.json({error:"Property access required."},{status:403});return Response.json({ok:true,people:await listCanonicalPeople()},{headers:{"cache-control":"no-store"}})}
export async function PATCH(request:Request){
 const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});if(!await userHasPermissionResolved(user,"USER_EDIT"))return permissionDenied("USER_EDIT");
 const body=await request.json().catch(()=>null);if(!body||typeof body.personId!=="string")return Response.json({error:"personId is required."},{status:400});
 const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192"))return Response.json({error:"Property access required."},{status:403});
 const canCertify=await userHasPermissionResolved(user,"TRAINING_CERTIFY");
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocument("tools"),state=stateOf(doc?.state),person=state.people?.find(row=>row.id===body.personId);if(!person)return Response.json({error:"Person not found."},{status:404});
  if(!body.expectedPerson||JSON.stringify(person)!==JSON.stringify(body.expectedPerson))return Response.json({error:"This profile changed on another device. Reload and review before saving."},{status:409});
  let next:RosterPerson;try{next=updatePersonProfile(person,body.patch,canCertify);}catch(error){const message=error instanceof Error?error.message:"Invalid profile.";return Response.json({error:message},{status:message.includes("TRAINING_CERTIFY")?403:400});}
  const saved=await commitToolsCommand(doc,{...state,people:state.people!.map(row=>row.id===person.id?next:row)},user,"PERSON_PROFILE_UPDATED",person.id,{personId:person.id});
  if(saved.ok)return Response.json({ok:true,person:next},{headers:{"cache-control":"no-store"}});
 }
 return Response.json({error:"People state changed on another device. Review and try again."},{status:409});
}
export async function POST(request:Request){
 const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});if(!await userHasPermissionResolved(user,"USER_EDIT"))return permissionDenied("USER_EDIT");
 const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192"))return Response.json({error:"Property access required."},{status:403});
 const body=await request.json() as {action?:"CREATE";userId?:string;personId?:string;person?:Partial<Omit<RosterPerson,"id"|"userCode">>};
 if(body.action==="CREATE"){
  if(Array.isArray(body.person?.capabilities)&&body.person.capabilities.length&&!await userHasPermissionResolved(user,"TRAINING_CERTIFY"))return permissionDenied("TRAINING_CERTIFY");
  const input=body.person||{},name=String(input.name||"").trim(),primary=String(input.primaryFunction||"Front Desk") as ToolFunction;if(name.length<2)return Response.json({error:"Person name is required."},{status:400});if(!FUNCTIONS.includes(primary))return Response.json({error:"Invalid primary function."},{status:400});const selected=Array.isArray(input.functions)?input.functions.filter((value):value is ToolFunction=>FUNCTIONS.includes(value as ToolFunction)):[];const functions=selected.includes(primary)?selected:[primary,...selected];const authCodes=(await listAllUsers()).map(row=>row.userCode);
  for(let attempt=0;attempt<4;attempt++){
   const doc=await getSharedDocument("tools"),state=stateOf(doc?.state),people=state.people||[],retired=state.retiredUserCodes||[];const userCode=nextPermanentCode(people,retired,authCodes);if(!userCode)return Response.json({error:"All permanent User Codes are reserved. Existing people and access remain available."},{status:409});const person:RosterPerson={id:`PERSON-${randomUUID()}`,userCode,name,primaryFunction:primary,functions,phone:String(input.phone||""),email:String(input.email||""),availability:String(input.availability||""),notes:String(input.notes||""),active:true,capabilities:Array.isArray(input.capabilities)?input.capabilities.filter(value=>typeof value==="string"):[]};const next={...state,people:[...people,person],retiredUserCodes:retired};const saved=await saveSharedDocument("tools",next,doc?.revision||0,user.displayName);if(!saved.ok)continue;await appendOperationalEvent({propertyId:"8335835769864192",eventType:"PERSON_CREATED",source:"HOUSE_OS",entityType:"PERSON",entityId:person.id,personId:person.id,actor:user.displayName,payload:{name:person.name,userCode:person.userCode}});return Response.json({ok:true,person},{headers:{"cache-control":"no-store"}});
  }
  return Response.json({error:"People state changed on another device. Try again."},{status:409});
 }
 if(!await userHasPermissionResolved(user,"USER_PERMISSION_CHANGE"))return permissionDenied("USER_PERMISSION_CHANGE");
 if(!body.userId||!body.personId)return Response.json({error:"userId and personId are required."},{status:400});try{const person=await bindUserToPerson(body.userId,body.personId,user.displayName);await appendOperationalEvent({propertyId:"8335835769864192",eventType:"PERSON_AUTH_BOUND",source:"HOUSE_OS",entityType:"PERSON",entityId:body.personId,personId:body.personId,actor:user.displayName,payload:{authUserId:body.userId}});return Response.json({ok:true,person});}catch(error){return Response.json({error:error instanceof Error?error.message:"Could not bind person."},{status:409})}
}
export async function DELETE(request:Request){
 const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});if(!await userHasPermissionResolved(user,"USER_EDIT"))return permissionDenied("USER_EDIT");
 const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192"))return Response.json({error:"Property access required."},{status:403});
 const body=await request.json().catch(()=>null);if(typeof body?.personId!=="string")return Response.json({error:"personId is required."},{status:400});
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocument("tools"),state=stateOf(doc?.state),person=state.people?.find(row=>row.id===body.personId);if(!person)return Response.json({error:"Person not found."},{status:404});
  // References can exist in retained Requirements, transfers and verification,
  // beyond the current Tools document. Permanent people are never hard-deleted.
  const saved=await commitToolsCommand(doc,{...state,people:state.people!.map(row=>row.id===person.id?{...row,active:false}:row)},user,"PERSON_DEACTIVATED",person.id,{personId:person.id});
  if(saved.ok)return Response.json({ok:true,mode:"DEACTIVATE",personId:person.id,name:person.name,userCode:person.userCode||null},{headers:{"cache-control":"no-store"}});
 }
 return Response.json({error:"People state changed on another device. Try again."},{status:409});
}
