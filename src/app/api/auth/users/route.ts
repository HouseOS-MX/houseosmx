import {administerUser,AccountCommandError} from "@/server/user-administration-command";
import {cookies} from "next/headers";
import {getSharedDocument,listAllUsers,sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved,resolvedAccessProfileForUser} from "@/server/access-control";
import {listUserAccessAssignments} from "@/server/access-assignments";
import {allPermissions,positions,type Permission,type PropertyScope,type Position} from "@/config/access/permissions";
import {canonicalPersonForUser,listCanonicalPeople} from "@/server/person-model";
import type {ToolsState} from "@/domain/tools";
export const runtime="nodejs";
async function current(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
async function requirePermission(actor:NonNullable<Awaited<ReturnType<typeof current>>>,permission:Permission){return await userHasPermissionResolved(actor,permission)?null:permissionDenied(permission)}
const validPermissions=(value:unknown):value is "ROLE_DEFAULT"|"ALL"|Permission[]=>value==="ROLE_DEFAULT"||value==="ALL"||(Array.isArray(value)&&value.every(p=>allPermissions.includes(p as Permission)));
const validProperties=(value:unknown):value is PropertyScope=>value==="ALL"||(Array.isArray(value)&&value.every(p=>typeof p==="string"&&Boolean(p.trim())));
async function nextIdentityCode(){const [users,people,tools]=await Promise.all([listAllUsers(),listCanonicalPeople(),getSharedDocument("tools")]);const state=tools?.state&&typeof tools.state==="object"&&!Array.isArray(tools.state)?tools.state as Partial<ToolsState>:{};const reserved=[...users.map(row=>row.userCode),...people.map(row=>row.userCode),...(state.retiredUserCodes||[])].filter(value=>/^\d{2}$/.test(value)).map(Number).filter(value=>value>0&&value<=99);const next=(reserved.length?Math.max(...reserved):0)+1;if(next>99)throw new Error("No House OS user codes remain.");return String(next).padStart(2,"0")}
export async function GET(){const actor=await current();if(!actor)return Response.json({error:"Unauthorized"},{status:401});const denied=await requirePermission(actor,"USER_VIEW");if(denied)return denied;const users=await listAllUsers();const profiles=await Promise.all(users.map(async user=>({user,profile:await resolvedAccessProfileForUser(user),person:await canonicalPersonForUser(user.id)})));return Response.json({users:profiles,assignments:await listUserAccessAssignments(),nextUserCode:await nextIdentityCode()},{headers:{"cache-control":"no-store"}});}
async function command(request:Request,mode:"CREATE"|"UPDATE"){
 const actor=await current();if(!actor)return Response.json({error:"Unauthorized"},{status:401});
 const body=await request.json().catch(()=>null);if(!body)return Response.json({error:"A user command is required."},{status:400});
 try{return Response.json(await administerUser(mode,actor.id,body),{headers:{"cache-control":"no-store"}});}
 catch(error){return Response.json({error:error instanceof Error?error.message:"Account command failed."},{status:error instanceof AccountCommandError?error.status:409,headers:{"cache-control":"no-store"}});}
}
export async function POST(request:Request){return command(request,"CREATE");}
export async function PATCH(request:Request){return command(request,"UPDATE");}
