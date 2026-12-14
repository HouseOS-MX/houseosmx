import {describe,expect,it} from "vitest";
import {readFileSync,readdirSync,statSync} from "node:fs";
import {join,relative} from "node:path";
import {permissionForProductionPath} from "@/config/access/production-route-permissions";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";
import {withRuntimeStateCollections} from "@/domain/runtime-state-compat";

const root=process.cwd();
const read=(path:string)=>readFileSync(join(root,path),"utf8");

function sourceFiles(dir:string):string[]{
 const absolute=join(root,dir),out:string[]=[];
 for(const name of readdirSync(absolute)){
  const path=join(absolute,name),stats=statSync(path);
  if(stats.isDirectory())out.push(...sourceFiles(relative(root,path)));
  else if(/\.(ts|tsx)$/.test(name))out.push(relative(root,path));
 }
 return out;
}

const productionRoutes:Record<string,string>={
 "/operations/overview":"HOUSE_OVERVIEW_VIEW",
 "/operations/rooms":"LIVING_HOUSE_VIEW",
 "/operations/housekeeping":"HOUSEKEEPING_VIEW",
 "/app":"FRONT_DESK_VIEW",
 "/operations/capacity":"FRONT_DESK_VIEW",
 "/operations/handover":"HANDOVER_VIEW",
 "/operations/automation":"OPERATIONS_VIEW",
 "/operations/guest-care":"GUEST_CASE_VIEW",
 "/operations/guest-intelligence":"GUEST_HISTORY_VIEW",
 "/operations/events":"EVENTS_VIEW",
 "/operations/bar":"BAR_VIEW",
 "/operations/inventory":"BAR_STOCK_VIEW",
 "/operations/cloudbeds":"CLOUDBEDS_INTEGRATION_VIEW",
 "/operations/cloudbeds/finance":"OWNER_FINANCIAL_PULSE",
 "/operations/requirements/REQ-1":"OPERATIONS_VIEW",
 "/operations/three-s":"OPERATIONS_VIEW",
 "/operations/senses":"OPERATIONS_VIEW",
 "/operations/signals":"OPERATIONS_VIEW",
 "/owner":"OWNER_FINANCIAL_HEALTH",
 "/owner/history":"FINANCIAL_HISTORY",
 "/operations/money":"MONEY_CONTROL",
 "/operations/audit":"SYSTEM_AUDIT_VIEW",
 "/operations/integrations":"INTEGRATION_HEALTH_VIEW",
 "/tools/users":"USER_VIEW",
 "/tools/people":"USER_VIEW",
 "/tools/access":"USER_VIEW",
};

const governedApiRoutes=[
 "src/app/api/housekeeping/condition/route.ts",
 "src/app/api/housekeeping/stayover/route.ts",
 "src/app/api/housekeeping/work/route.ts",
 "src/app/api/front-desk/late-checkout/route.ts",
 "src/app/api/front-desk/no-show/route.ts",
 "src/app/api/front-desk/closing/route.ts",
 "src/app/api/operations/capacity/route.ts",
 "src/app/api/requirements/[id]/route.ts",
 "src/app/api/auth/users/route.ts",
 "src/app/api/shared/[scope]/route.ts",
];

const bannedProductionPatterns:Array<[RegExp,string]>=[
 [/\bmockData\b/i,"mockData"],
 [/\bdemoData\b/i,"demoData"],
 [/\bsampleData\b/i,"sampleData"],
 [/\bfakeData\b/i,"fakeData"],
 [/SIMULATED PRODUCTION/i,"SIMULATED PRODUCTION"],
 [/FAKE PRODUCTION/i,"FAKE PRODUCTION"],
];

describe("W3.12 production foundation hardening",()=>{
 it("routes every core production module through an explicit permission",()=>{
  for(const [route,permission] of Object.entries(productionRoutes))expect(permissionForProductionPath(route),route).toBe(permission);
 });

 it("keeps W3.5-W3.11 and shared mutation APIs behind authenticated resolved permissions",()=>{
  for(const path of governedApiRoutes){
   const source=read(path);
   expect(source,path).toContain("sessionUser");
   expect(/userHasPermissionResolved|resolvedAccessProfileForUser/.test(source),`${path} must use the authenticated resolved user profile`).toBe(true);
  }
 });

 it("keeps browser fixtures impossible in a normal deployment",()=>{
  for(const path of ["src/app/api/system/e2e/no-show/route.ts","src/app/api/system/e2e/capacity/route.ts"]){
   const source=read(path);
   expect(source,path).toContain('process.env.HOUSEOS_E2E!=="1"');
   expect(source,path).toContain("SYSTEM_CONFIG_EDIT");
   expect(source,path).toContain("sessionUser");
  }
 });

 it("normalizes missing historical House collections without manufacturing operating facts",()=>{
  const projected=withRuntimeStateCollections({operatingDate:"2026-09-05",role:"Reception",rooms:{"room-1":"READY"}}) as Record<string,unknown>;
  expect(projected.operatingDate).toBe("2026-09-05");
  expect(projected.rooms).toEqual({"room-1":"READY"});
  expect(projected.guestCases).toEqual([]);
  expect(projected.tasks).toEqual([]);
  expect(projected.handovers).toEqual([]);
  expect(projected).not.toHaveProperty("simulation");
 });

 it("keeps the canonical unavailable-state wording centralized",()=>{
  expect(NOT_AVAILABLE_YET).toBe("Not available yet");
  expect(read("src/app/owner/page.tsx")).toContain("NOT_AVAILABLE_YET");
  expect(read("src/components/ManagementActions.tsx")).toContain("NOT_AVAILABLE_YET");
 });

 it("rejects obvious demo/mock production-value identifiers across operating, Front Desk, owner and Tools UI source",()=>{
  const files=[...sourceFiles("src/app/operations"),...sourceFiles("src/app/app"),...sourceFiles("src/app/owner"),...sourceFiles("src/app/tools"),...sourceFiles("src/components")];
  const violations:string[]=[];
  for(const path of files){
   const source=read(path);
   for(const [pattern,label] of bannedProductionPatterns)if(pattern.test(source))violations.push(`${path}: ${label}`);
  }
  expect(violations).toEqual([]);
 });
});
