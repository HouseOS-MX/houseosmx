import {allPermissions,type AccessProfile,type Permission,type PropertyScope} from "@/config/access/permissions";

export type AdminSafetyUser={
  id:string;
  active:boolean;
  profile:AccessProfile|null;
};

export function isCompletePermissionSet(permissions:"ALL"|"ROLE_DEFAULT"|Permission[]){
 return permissions==="ALL"||(Array.isArray(permissions)&&allPermissions.every(permission=>permissions.includes(permission)));
}
export function isFullAccessAdministrator(user:AdminSafetyUser){
 return Boolean(user.active&&user.profile&&isCompletePermissionSet(user.profile.permissions)&&user.profile.properties==="ALL");
}

export function wouldRemoveLastAdministrator(args:{
  users:AdminSafetyUser[];
  targetId:string;
  nextActive:boolean;
  nextPermissions:"ALL"|"ROLE_DEFAULT"|Permission[];
  nextProperties:PropertyScope;
}){
  const target=args.users.find(user=>user.id===args.targetId);
  if(!target||!isFullAccessAdministrator(target))return false;
  const anotherAdministrator=args.users.some(user=>user.id!==args.targetId&&isFullAccessAdministrator(user));
  if(anotherAdministrator)return false;
  return !(args.nextActive&&isCompletePermissionSet(args.nextPermissions)&&args.nextProperties==="ALL");
}
