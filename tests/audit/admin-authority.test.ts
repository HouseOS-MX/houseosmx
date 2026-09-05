import {describe,expect,it} from "vitest";
import {allPermissions,masterAccessProfile,type AccessProfile} from "@/config/access/permissions";
import {effectiveSelection,userAdministrationBoundary} from "@/domain/user-administration";
import {isFullAccessAdministrator,wouldRemoveLastAdministrator} from "@/server/admin-safety";
const limited:AccessProfile={id:"admin",label:"limited",mode:"USER",properties:["P1"],permissions:["USER_CREATE","USER_EDIT","USER_ROLE_CHANGE","USER_PIN_RESET","USER_PERMISSION_CHANGE","USER_PROPERTY_CHANGE"]};
describe("AV-001 effective user-administration authority",()=>{
 it("checks an implicit Owner ROLE_DEFAULT grant",()=>expect(userAdministrationBoundary(limited,null,{permissions:effectiveSelection("Owner","ROLE_DEFAULT"),properties:["P1"]})).not.toBeNull());
 it("checks the ALL literal",()=>expect(userAdministrationBoundary(limited,null,{permissions:"ALL",properties:["P1"]})).not.toBeNull());
 it("checks all permissions represented as an array",()=>expect(userAdministrationBoundary(limited,null,{permissions:allPermissions,properties:["P1"]})).not.toBeNull());
 it("cannot reset or modify a superior account",()=>expect(userAdministrationBoundary(limited,masterAccessProfile,{permissions:limited.permissions,properties:["P1"]})).not.toBeNull());
 it("cannot expand property scope even with the full-access grant capability",()=>expect(userAdministrationBoundary({...limited,permissions:[...limited.permissions as typeof allPermissions,"USER_FULL_ACCESS_GRANT"]},null,{permissions:"ALL",properties:"ALL"})).not.toBeNull());
 it("permits an explicit global master to grant authority",()=>expect(userAdministrationBoundary(masterAccessProfile,null,{permissions:"ALL",properties:"ALL"})).toBeNull());
 it("recognizes the Owner's effective all-permission array as an administrator",()=>expect(isFullAccessAdministrator({id:"owner",active:true,profile:{...masterAccessProfile,permissions:allPermissions}})).toBe(true));
 it("protects the last array-based administrator",()=>expect(wouldRemoveLastAdministrator({users:[{id:"owner",active:true,profile:{...masterAccessProfile,permissions:allPermissions}}],targetId:"owner",nextActive:false,nextPermissions:allPermissions,nextProperties:"ALL"})).toBe(true));
 it("preserves the administrator when an equivalent array remains",()=>expect(wouldRemoveLastAdministrator({users:[{id:"owner",active:true,profile:masterAccessProfile}],targetId:"owner",nextActive:true,nextPermissions:allPermissions,nextProperties:"ALL"})).toBe(false));
});
