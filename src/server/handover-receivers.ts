import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {listAllUsers} from "@/server/house-store";
import {listCanonicalPeople} from "@/server/person-model";
import {resolvedAccessProfileForUser} from "@/server/access-control";

export async function eligibleHandoverReceivers(propertyId:string){
 const [people,users]=await Promise.all([listCanonicalPeople(),listAllUsers()]);
 const eligible=await Promise.all(people.filter(person=>person.active&&person.operational&&person.auth?.active).map(async person=>{
  const user=users.find(user=>user.id===person.auth?.userId);if(!user)return null;
  const profile=await resolvedAccessProfileForUser(user);
  return profile&&hasPropertyAccess(profile,propertyId)&&hasPermission(profile,"HANDOVER_VIEW")&&hasPermission(profile,"SHIFT_EXECUTION")?{id:person.id,name:person.displayName,primaryFunction:person.primaryFunction||null}:null;
 }));
 return eligible.filter((person):person is NonNullable<typeof person>=>Boolean(person)).sort((a,b)=>a.name.localeCompare(b.name));
}
