import type {RosterPerson} from "@/domain/tools";
import {resolvedAccessProfileForUser,userHasPermissionResolved} from "@/server/access-control";
import {wouldRemoveLastAdministrator} from "@/server/admin-safety";
import {getUserAccessAssignment} from "@/server/access-assignments";
import {userGrantDenial} from "@/server/user-grant-policy";
import {updateUserProfile,type StoredUser} from "@/server/house-store";
import type {Position} from "@/config/access/permissions";

export class PersonLifecycleError extends Error{constructor(message:string,readonly status=409){super(message);}}

/** Check every authority boundary before either Person or Auth is changed. */
export async function suspendAttachedPersonAccess(actor:StoredUser,person:RosterPerson,people:RosterPerson[],users:StoredUser[]){
 if(!person.authUserId)return;
 const target=users.find(user=>user.id===person.authUserId);
 if(!target)throw new PersonLifecycleError("Attached login was not found. Reconcile the explicit binding before deactivation.");
 if(people.filter(row=>row.authUserId===target.id).length!==1)throw new PersonLifecycleError("Attached login has ambiguous Person bindings. Reconcile before deactivation.");
 if(!await userHasPermissionResolved(actor,"USER_SUSPEND"))throw new PersonLifecycleError("Permission required: USER_SUSPEND. Person and login were not changed.",403);
 if(actor.id===target.id)throw new PersonLifecycleError("You cannot deactivate the Person attached to your own active session.",400);
 const assignment=await getUserAccessAssignment(target.id),grant={role:target.role as Position,permissions:assignment?.permissions??"ROLE_DEFAULT" as const,properties:assignment?.properties??(target.role==="Owner"?"ALL" as const:[process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192"])};
 const denied=userGrantDenial(await resolvedAccessProfileForUser(actor),grant,grant);if(denied)throw new PersonLifecycleError(denied,403);
 const safety=await Promise.all(users.map(async user=>({id:user.id,active:user.active,profile:await resolvedAccessProfileForUser(user)})));
 const targetProfile=safety.find(user=>user.id===target.id)?.profile;
 if(wouldRemoveLastAdministrator({users:safety,targetId:target.id,nextActive:false,nextPermissions:targetProfile?.permissions??[],nextProperties:targetProfile?.properties??[]}))throw new PersonLifecycleError("Cannot deactivate the last Full Access administrator with access to all properties.");
 // Access termination precedes Person CAS. A failed Person save stays safe:
 // access remains suspended; no automatic reactivation/compensating rollback.
 await updateUserProfile(target.id,{active:false});
}
