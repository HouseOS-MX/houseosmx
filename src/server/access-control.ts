import {measureActionPhase} from "@/server/action-timing";
import {explicitPersonForAuthUser} from "@/domain/person-auth-binding";
import type {ToolsState} from "@/domain/tools";
import {readSharedDocumentFields,type StoredUser} from "@/server/house-store";
import {rolePermissions,hasPermission,hasPropertyAccess,type AccessProfile,type Permission,type Position} from "@/config/access/permissions";
import {expandPermissionCompatibility} from "@/config/access/permission-compat";
import {getUserAccessAssignment,type UserAccessAssignment} from "@/server/access-assignments";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export function isPosition(value:string):value is Position{return Object.prototype.hasOwnProperty.call(rolePermissions,value)}
export function accessProfileForUser(user:StoredUser):AccessProfile|null{if(!isPosition(user.role))return null;return{id:`role-${user.role.toLowerCase().replaceAll(" ","-")}`,label:`${user.role} default`,mode:"ROLE",permissions:expandPermissionCompatibility(rolePermissions[user.role]),properties:user.role==="Owner"?"ALL":[PROPERTY_ID]};}
// A Reception login can also belong to a night worker. Use the linked
// person's primary department, never a shift, display name or access code.
const deskPermissions:Permission[]=[
 "HOUSE_STATE_VIEW","HOUSE_MAP_VIEW","TODAY_CONTEXT_VIEW","ROOM_OCCUPANCY_VIEW","BED_DETAIL_VIEW",
 "TURNOVER_VIEW","BLOCKED_BEDS_VIEW","HOUSE_COVERAGE_VIEW","SHIFT_EXECUTION","DAILY_BRIEFING","EVENTS_VIEW",
 "FRONT_DESK_VIEW","FRONT_DESK_VERIFY","ARRIVALS_VIEW","DEPARTURES_VIEW","IN_HOUSE_GUEST_VIEW",
 "RESERVATION_DETAIL_VIEW","GUEST_BALANCE_VIEW","GUEST_MOMENTS_VIEW","GUEST_VIEW","GUEST_ISSUE_LOG",
 "GUEST_REQUEST_LOG","GUEST_CASE_VIEW","GUEST_CASE_CREATE","GUEST_CASE_EDIT","GUEST_CASE_ASSIGN",
 "GUEST_CASE_ESCALATE","GUEST_CASE_CLOSE","GUEST_FOLLOWUP_RESOLVE","GUEST_CONDUCT_REPORT",
 "GUEST_CONDUCT_EVIDENCE_ADD","GUEST_CONDUCT_LEVEL1_ACTION","LATE_CHECKOUT_APPROVE",
 "LATE_CHECKOUT_EDIT","LATE_CHECKOUT_EXECUTE","BELONGINGS_ACTION_EXECUTE","EXTRA_NIGHT_ACTION_EXECUTE",
 "BED_DISCREPANCY_REPORT","BED_DISCREPANCY_RECONCILE","BED_READY_VERIFY","BED_READY_REJECT"
];
// Bulk permission reviews resolve many users concurrently. Share only the
// in-flight directory read, never a completed decision or a user's permissions.
let pendingRoster:ReturnType<typeof readSharedDocumentFields>|undefined;
async function receptionRoster(){
 const read=pendingRoster??=readSharedDocumentFields("tools",["people"]);
 try{return await read;}finally{if(pendingRoster===read)pendingRoster=undefined;}
}
const scopedReception=(user:StoredUser)=>user.role==="Reception"&&user.active&&PROPERTY_ID==="8335835769864192";
async function resolvedAccessProfileForUserUntimed(user:StoredUser):Promise<AccessProfile|null>{
 if(!isPosition(user.role))return null;
 if(!scopedReception(user))
  return accessWithAssignment(user,await getUserAccessAssignment(user.id));
 const [assignment,roster]=await Promise.all([getUserAccessAssignment(user.id),receptionRoster()]);
 if(!roster)return accessWithAssignment(user,assignment);
 return accessWithRoster(user,assignment,(roster.state as Partial<ToolsState>|undefined)?.people);
}
/** Resolve a bulk review from one request-local snapshot with the same desk limits as login. */
export function accessWithRoster(user:StoredUser,assignment:UserAccessAssignment|null,people:ToolsState["people"]|undefined):AccessProfile|null{
 const profile=accessWithAssignment(user,assignment);
 if(!scopedReception(user)||!profile||!hasPropertyAccess(profile,PROPERTY_ID))return profile;
 if(!Array.isArray(people))throw Error("Staff directory unavailable.");
 const person=explicitPersonForAuthUser(people,user.id,user.userCode);
 if(!person){
  if(people.some(p=>p.authUserId===user.id&&p.primaryFunction==="Front Desk"))return null;
  return profile;
 }
 if(person.primaryFunction!=="Front Desk"||person.staffType==="VOLUNTEER")return profile;
 const permissions=deskPermissions.filter(permission=>hasPermission(profile,permission));
 // Intake alone scopes reads to this reporter's tickets. No team queue or close authority.
 if(hasPermission(profile,"FRONT_DESK_VIEW")||hasPermission(profile,"MAINTENANCE_CREATE"))permissions.push("MAINTENANCE_CREATE");
 const deskPersonalHandover=hasPermission(profile,"STAFF_OVERVIEW_VIEW")&&permissions.includes("SHIFT_EXECUTION")&&permissions.includes("FRONT_DESK_VIEW");
 return {...profile,frontDeskOnly:true,deskPersonalHandover,permissions};
}
export function accessWithAssignment(user:StoredUser,assignment:UserAccessAssignment|null):AccessProfile|null{
 const base=accessProfileForUser(user);if(!base)return null;if(!assignment)return base;const permissions=assignment.permissions==="ROLE_DEFAULT"?base.permissions:assignment.permissions==="ALL"?"ALL":expandPermissionCompatibility(assignment.permissions);return{id:`user-${user.id}`,label:`${user.displayName} access`,mode:"USER",permissions,properties:assignment.properties};}
export function userHasPermission(user:StoredUser,permission:Permission){const profile=accessProfileForUser(user);return Boolean(profile&&hasPermission(profile,permission))}
export async function userHasPermissionResolved(user:StoredUser,permission:Permission,propertyId=PROPERTY_ID){const profile=await resolvedAccessProfileForUser(user);return Boolean(profile&&hasPermission(profile,permission)&&hasPropertyAccess(profile,propertyId))}
export function permissionDenied(permission:Permission){return Response.json({ok:false,error:`Permission required: ${permission}.`},{status:403,headers:{"cache-control":"no-store"}})}

export async function resolvedAccessProfileForUser(user:StoredUser){return measureActionPhase("authorization",()=>resolvedAccessProfileForUserUntimed(user));}
