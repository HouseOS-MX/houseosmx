import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {bindUserToPerson,listCanonicalPeople} from "@/server/person-model";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {appendOperationalEvent} from "@/server/binding-store";
export const runtime="nodejs";export const dynamic="force-dynamic";
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
export async function GET(){const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});if(!await userHasPermissionResolved(user,"USER_VIEW"))return permissionDenied("USER_VIEW");return Response.json({ok:true,people:await listCanonicalPeople()},{headers:{"cache-control":"no-store"}})}
export async function POST(request:Request){const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});if(!await userHasPermissionResolved(user,"USER_EDIT"))return permissionDenied("USER_EDIT");const body=await request.json() as {userId?:string;personId?:string};if(!body.userId||!body.personId)return Response.json({error:"userId and personId are required."},{status:400});try{const person=await bindUserToPerson(body.userId,body.personId,user.displayName);await appendOperationalEvent({propertyId:"8335835769864192",eventType:"PERSON_AUTH_BOUND",source:"HOUSE_OS",entityType:"PERSON",entityId:body.personId,personId:body.personId,actor:user.displayName,payload:{authUserId:body.userId}});return Response.json({ok:true,person});}catch(error){return Response.json({error:error instanceof Error?error.message:"Could not bind person."},{status:409})}}
