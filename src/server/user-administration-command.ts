import {randomUUID} from "node:crypto";
import {getSharedDocument,listAllUsers,type StoredUser} from "@/server/house-store";
import {allPermissions,positions,hasPermission,hasPropertyAccess,type Position,type Permission,type PropertyScope,type AccessProfile} from "@/config/access/permissions";
import {effectiveSelection,userAdministrationBoundary} from "@/domain/user-administration";
import {wouldRemoveLastAdministrator} from "@/server/admin-safety";
import {autoBindExactName} from "@/server/person-model";
import type {ToolsState} from "@/domain/tools";
import type {UserAccessAssignment} from "@/server/access-assignments";
import {commitUserCommand,userIdentitySnapshot} from "@/server/user-command-store";
const PROPERTY="8335835769864192";
export class AccountCommandError extends Error{constructor(message:string,readonly status=400){super(message);}}
type Input={userId?:string;displayName?:string;role?:Position;pin?:string;userCode?:string;active?:boolean;permissions?:"ROLE_DEFAULT"|"ALL"|Permission[];properties?:PropertyScope};
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
export async function administerUser(mode:"CREATE"|"UPDATE"|"BOOTSTRAP",actorId:string|null,value:unknown){
 const body=object(value) as Input;
 const allowed=new Set(["userId","displayName","role","pin","userCode","active","permissions","properties"]);
 if(Object.keys(body).some(key=>!allowed.has(key)))throw new AccountCommandError("Unsupported user command field.");
 if(mode==="UPDATE"&&!Object.keys(body).some(key=>["displayName","role","pin","active","permissions","properties"].includes(key)))throw new AccountCommandError("A specific account change is required.");
 if(body.role!==undefined&&!positions.includes(body.role))throw new AccountCommandError("Invalid position.");
 if(body.active!==undefined&&typeof body.active!=="boolean")throw new AccountCommandError("active must be a boolean.");
 if(body.permissions!==undefined&&body.permissions!=="ROLE_DEFAULT"&&body.permissions!=="ALL"&&(!Array.isArray(body.permissions)||body.permissions.some(p=>!allPermissions.includes(p))))throw new AccountCommandError("Invalid permissions.");
 if(body.properties!==undefined&&body.properties!=="ALL"&&(!Array.isArray(body.properties)||body.properties.some(p=>p!==PROPERTY)))throw new AccountCommandError("Only the configured single property is supported.");
 if(body.pin!==undefined&&(typeof body.pin!=="string"||!/^\d{4}$/.test(body.pin)))throw new AccountCommandError("PIN must contain exactly four digits.");
 const [users,access,toolsDoc]=await Promise.all([listAllUsers(),getSharedDocument("access"),getSharedDocument("tools")]);
 const assignments=(object(access?.state).assignments||{}) as Record<string,UserAccessAssignment>;
 const profileFor=(user:StoredUser):AccessProfile=>{const assigned=assignments[user.id];return{id:user.id,label:user.displayName,mode:"USER",permissions:effectiveSelection(user.role as Position,assigned?.permissions||"ROLE_DEFAULT"),properties:assigned?.properties??(user.role==="Owner"?"ALL":[PROPERTY])};};
 const actor=users.find(user=>user.id===actorId&&user.active),target=mode==="UPDATE"?users.find(user=>user.id===body.userId):undefined;
 if(mode==="BOOTSTRAP"){if(users.length)throw new AccountCommandError("House OS already has users.",409);}
 else if(!actor)throw new AccountCommandError("Acting account is unavailable.",401);
 if(mode==="UPDATE"&&!target)throw new AccountCommandError("Target account not found.",404);
 const profile=actor?profileFor(actor):null;
 const require=(p:Permission)=>{if(!profile||!hasPermission(profile,p)||!hasPropertyAccess(profile,PROPERTY))throw new AccountCommandError(`Permission required: ${p}.`,403);};
 if(mode==="CREATE")require("USER_CREATE");
 if(mode==="UPDATE"){
  if(body.displayName!==undefined)require("USER_EDIT");if(body.role!==undefined)require("USER_ROLE_CHANGE");if(body.pin!==undefined)require("USER_PIN_RESET");
  if(body.active!==undefined&&body.active!==target!.active){require(body.active?"USER_REACTIVATE":"USER_SUSPEND");if(!body.active&&actorId===target!.id)throw new AccountCommandError("You cannot suspend your own active session.");}
  if(body.userCode!==undefined&&body.userCode!==target!.userCode)throw new AccountCommandError("Permanent User Codes cannot be changed.");
 }
 if(mode!=="BOOTSTRAP"){
  if(body.permissions!==undefined)require(body.permissions==="ALL"?"USER_FULL_ACCESS_GRANT":"USER_PERMISSION_CHANGE");
  if(body.properties!==undefined)require("USER_PROPERTY_CHANGE");
 }
 const role=mode==="BOOTSTRAP"?"Owner":body.role||target?.role||"Reception";
 const selection=mode==="BOOTSTRAP"?"ROLE_DEFAULT":body.permissions??(target?assignments[target.id]?.permissions:undefined)??"ROLE_DEFAULT";
 const properties:PropertyScope=mode==="BOOTSTRAP"?"ALL":body.properties??(target?profileFor(target).properties:role==="Owner"?"ALL":profile!.properties);
 const nextPermissions=effectiveSelection(role as Position,selection),active=body.active??target?.active??true;
 if(profile){const boundary=userAdministrationBoundary(profile,target?profileFor(target):null,{permissions:nextPermissions,properties});if(boundary)throw new AccountCommandError(boundary,403);}
 if(target&&wouldRemoveLastAdministrator({users:users.map(user=>({id:user.id,active:user.active,profile:profileFor(user)})),targetId:target.id,nextActive:active,nextPermissions,nextProperties:properties}))throw new AccountCommandError("House OS requires at least one active Full Access administrator.",409);
 const name=body.displayName===undefined?target?.displayName||"":typeof body.displayName==="string"?body.displayName.trim():"";if(name.length<2)throw new AccountCommandError("Display name is required.");
 const tools=object(toolsDoc?.state) as Partial<ToolsState>,matches=(tools.people||[]).filter(person=>person.name.trim().toLowerCase()===name.toLowerCase()),person=matches.length===1?matches[0]:null;
 if(!target&&person?.authUserId)throw new AccountCommandError("This operational person already has login access.",409);
 if(!target&&person&&!person.userCode)throw new AccountCommandError("This person needs a permanent User Code before enabling access.",409);
 if(!target&&person&&body.userCode&&body.userCode!==person.userCode)throw new AccountCommandError("The existing permanent User Code must be preserved.",409);
 const reserved=[...users.map(user=>user.userCode),...(tools.people||[]).map(p=>p.userCode||""),...(tools.retiredUserCodes||[])].filter(code=>/^\d{2}$/.test(code)).map(Number);
 const proposed=target?.userCode||person?.userCode||body.userCode||String((reserved.length?Math.max(...reserved):0)+1).padStart(2,"0");
 if(!/^\d{2}$/.test(proposed)||proposed==="00")throw new AccountCommandError("User code must be 01–99.");
 if(!target&&!person&&reserved.includes(Number(proposed)))throw new AccountCommandError("This User Code is already reserved.",409);
 const at=new Date().toISOString(),user:StoredUser={id:target?.id||randomUUID(),userCode:proposed,displayName:name,role,active,createdAt:target?.createdAt||at};
 const actorName=actor?.displayName||"SYSTEM · initial setup",assignment:UserAccessAssignment={userId:user.id,permissions:selection,properties,updatedAt:at,updatedBy:actorName};
 await commitUserCommand({mode,actorId,actorName,expectedUsers:userIdentitySnapshot(users),expectedAccessRevision:access?.revision||0,expectedToolsRevision:toolsDoc?.revision||0,user,assignment,pin:body.pin});
 let personBinding=null,projectionWarning:string|undefined;
 try{personBinding=await autoBindExactName(user,actorName);}catch{projectionWarning="Account and permissions saved. Person binding needs reconciliation.";}
 return{user,profile:{id:user.id,label:user.displayName,mode:"USER" as const,permissions:nextPermissions,properties},person:personBinding,projectionWarning,sessionsRevoked:mode==="UPDATE"};
}
