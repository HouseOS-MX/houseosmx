import type {RosterPerson} from "@/domain/tools";

export type PersonRoleLabel={personId:string;role:string|null;state:"LINKED"|"UNLINKED"|"SUSPENDED"|"UNAVAILABLE";customPermissions:boolean};
export function projectPersonRoles(people:Pick<RosterPerson,"id"|"authUserId">[],users:{id:string;role:string;active:boolean}[],assignments:Record<string,{permissions:unknown}>):PersonRoleLabel[]{
 return people.map(person=>{
  if(!person.authUserId)return{personId:person.id,role:null,state:"UNLINKED",customPermissions:false};
  const user=users.find(row=>row.id===person.authUserId);
  if(!user)return{personId:person.id,role:null,state:"UNAVAILABLE",customPermissions:false};
  const assignment=assignments[user.id];
  return{personId:person.id,role:user.role,state:user.active?"LINKED":"SUSPENDED",customPermissions:Boolean(assignment&&assignment.permissions!=="ROLE_DEFAULT")};
 });
}
export function personRoleText(value:PersonRoleLabel|undefined){
 if(!value||value.state==="UNAVAILABLE")return"Access role unavailable";
 if(value.state==="UNLINKED")return"Unlinked account";
 return`${value.role}${value.state==="SUSPENDED"?" (access suspended)":""}${value.customPermissions?" (custom permissions)":""}`;
}
export const staffTypeText=(value:RosterPerson["staffType"])=>value==="VOLUNTEER"?"Volunteer":value==="STAFF"?"Staff":"Staff type not recorded";
