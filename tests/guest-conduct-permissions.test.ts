import {describe,expect,it} from "vitest";
import {rolePermissions,type Permission,type Position} from "@/config/access/permissions";

const has=(role:Position,permission:Permission)=>rolePermissions[role].includes(permission);
describe("Guest Conduct & Safety permissions",()=>{
 it.each(["Reception","Front Desk Lead","Night Staff"] as Position[])("allows %s to report facts, add references, and record a Level 1 warning",role=>{
  expect(has(role,"GUEST_CONDUCT_REPORT")).toBe(true);expect(has(role,"GUEST_CONDUCT_EVIDENCE_ADD")).toBe(true);expect(has(role,"GUEST_CONDUCT_LEVEL1_ACTION")).toBe(true);
 });
 it("keeps final warning with the Front Desk lead or management",()=>{
  expect(has("Reception","GUEST_CONDUCT_FINAL_WARNING")).toBe(false);expect(has("Night Staff","GUEST_CONDUCT_FINAL_WARNING")).toBe(false);expect(has("Front Desk Lead","GUEST_CONDUCT_FINAL_WARNING")).toBe(true);expect(has("General Manager","GUEST_CONDUCT_FINAL_WARNING")).toBe(true);
 });
 it("reserves classification and removal outcomes for management",()=>{
  for(const role of ["Reception","Front Desk Lead","Night Staff"] as Position[]){expect(has(role,"GUEST_CONDUCT_CLASSIFY")).toBe(false);expect(has(role,"GUEST_CONDUCT_REMOVAL_OUTCOME")).toBe(false);}
  for(const role of ["General Manager","Operations Manager","Owner"] as Position[]){expect(has(role,"GUEST_CONDUCT_CLASSIFY")).toBe(true);expect(has(role,"GUEST_CONDUCT_REMOVAL_OUTCOME")).toBe(true);}
 });
 it("reserves blacklist review for Owner and General Manager",()=>{
  for(const role of Object.keys(rolePermissions) as Position[])expect(has(role,"GUEST_CONDUCT_BLACKLIST_REVIEW")).toBe(["Owner","General Manager"].includes(role));
 });
});
