import {describe,expect,it} from "vitest";
import {wouldRemoveLastAdministrator,type AdminSafetyUser} from "@/server/admin-safety";
import type {AccessProfile} from "@/config/access/permissions";

const fullProfile:AccessProfile={id:"full",label:"Full access",mode:"USER",permissions:"ALL",properties:"ALL"};
const scopedProfile:AccessProfile={id:"scoped",label:"Scoped",mode:"USER",permissions:"ALL",properties:["8335835769864192"]};
const admin=(id:string,profile:AccessProfile=fullProfile,active=true):AdminSafetyUser=>({id,active,profile});

describe("last administrator protection",()=>{
  it("blocks downgrading the only full access administrator",()=>{
    expect(wouldRemoveLastAdministrator({users:[admin("a")],targetId:"a",nextActive:true,nextPermissions:["USER_VIEW"],nextProperties:"ALL"})).toBe(true);
  });

  it("blocks removing all-property access from the only full access administrator",()=>{
    expect(wouldRemoveLastAdministrator({users:[admin("a")],targetId:"a",nextActive:true,nextPermissions:"ALL",nextProperties:["8335835769864192"]})).toBe(true);
  });

  it("blocks suspending the only full access administrator",()=>{
    expect(wouldRemoveLastAdministrator({users:[admin("a")],targetId:"a",nextActive:false,nextPermissions:"ALL",nextProperties:"ALL"})).toBe(true);
  });

  it("allows changing one administrator when another active full access administrator remains",()=>{
    expect(wouldRemoveLastAdministrator({users:[admin("a"),admin("b")],targetId:"a",nextActive:false,nextPermissions:"ALL",nextProperties:"ALL"})).toBe(false);
  });

  it("does not count scoped or inactive full-access profiles as emergency administrators",()=>{
    expect(wouldRemoveLastAdministrator({users:[admin("a"),admin("b",scopedProfile),admin("c",fullProfile,false)],targetId:"a",nextActive:false,nextPermissions:"ALL",nextProperties:"ALL"})).toBe(true);
  });
});
