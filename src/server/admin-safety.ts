import type {AccessProfile,Permission,PropertyScope} from "@/config/access/permissions";

export type AdminSafetyUser={
  id:string;
  active:boolean;
  profile:AccessProfile|null;
};

export function isFullAccessAdministrator(user:AdminSafetyUser){
  return Boolean(user.active&&user.profile?.permissions==="ALL"&&user.profile.properties==="ALL");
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
  return !(args.nextActive&&args.nextPermissions==="ALL"&&args.nextProperties==="ALL");
}
