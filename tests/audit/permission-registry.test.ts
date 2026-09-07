import {describe,expect,it} from "vitest";
import {allPermissions,rolePermissions,type AccessProfile} from "@/config/access/permissions";
import {expandPermissionCompatibility} from "@/config/access/permission-compat";
import {projectHouseState} from "@/server/shared-state-policy";

describe("explicit runtime capability registry",()=>{
 it("registers every role capability for individual permission assignment",()=>{
  for(const [role,permissions] of Object.entries(rolePermissions)){
   for(const permission of permissions)expect(allPermissions,`${role}: ${permission}`).toContain(permission);
  }
 });
 it("preserves Owner execution while a read-only grant remains read-only",()=>{
  expect(rolePermissions.Owner).toContain("SHIFT_EXECUTION");
  expect(expandPermissionCompatibility(["FRONT_DESK_VIEW","USER_VIEW"])).not.toContain("SHIFT_EXECUTION");
  expect(expandPermissionCompatibility(["USER_VIEW"])).not.toContain("USER_ADMIN");
  const profile:AccessProfile={id:"owner",label:"Owner",mode:"ROLE",permissions:rolePermissions.Owner,properties:["8335835769864192"]};
  const state={tasks:[{id:"canonical-task"}]};
  expect((projectHouseState(state,profile) as Record<string,unknown>).tasks).toEqual(state.tasks);
 });
});
