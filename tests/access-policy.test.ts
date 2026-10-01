import {describe,expect,it} from "vitest";
import {hasPermission,masterAccessProfile,rolePermissions,type AccessProfile} from "@/config/access/permissions";
import {expandPermissionCompatibility} from "@/config/access/permission-compat";
import {isAllowedSharedScope,mergeAuthorizedHouseState,projectHouseState,scopePermission} from "@/server/shared-state-policy";

const profile=(role:keyof typeof rolePermissions):AccessProfile=>({id:`role-${role}`,label:role,mode:"ROLE",permissions:rolePermissions[role],properties:["8335835769864192"]});

describe("final access model",()=>{
  it("keeps an explicit full-access profile unrestricted",()=>{expect(hasPermission(masterAccessProfile,"OWNER_FINANCIAL_HEALTH")).toBe(true);expect(hasPermission(masterAccessProfile,"USER_ADMIN")).toBe(true);});
  it("does not grant owner financial data to General Manager by default",()=>{expect(rolePermissions["General Manager"]).not.toContain("OWNER_FINANCIAL_HEALTH");expect(rolePermissions["General Manager"]).not.toContain("GUEST_SENSITIVE_DATA");});
  it("limits manual reputation writes to designated management authority",()=>{
    expect(rolePermissions.Owner).toContain("REPUTATION_SNAPSHOT_CREATE");
    expect(rolePermissions["General Manager"]).toContain("REPUTATION_SNAPSHOT_CREATE");
    expect(rolePermissions["Operations Manager"]).toContain("REPUTATION_SNAPSHOT_CREATE");
    expect(rolePermissions["Front Desk Lead"]).not.toContain("REPUTATION_SNAPSHOT_CREATE");
    expect(rolePermissions.Reception).not.toContain("REPUTATION_SNAPSHOT_CREATE");
  });
  it("bridges granular user and front-desk capabilities to legacy gates during migration",()=>{const expanded=expandPermissionCompatibility(["USER_VIEW","FRONT_DESK_VIEW"]);expect(expanded).toContain("USER_ADMIN");expect(expanded).toContain("GUEST_VIEW");expect(expanded).toContain("SHIFT_EXECUTION");});
  it("keeps generic shared-scope validity and permissions in one registry",()=>{
    for(const scope of ["house","tools","control","access","guest-moments","housekeeping-2026-09-05","frontdesk-late-checkout-2026-09-05"])expect(isAllowedSharedScope(scope)).toBe(true);
    expect(isAllowedSharedScope("bar-inventory-standard")).toBe(false);
    expect(isAllowedSharedScope("bar-inventory-standard:8335835769864192")).toBe(false);
    expect(isAllowedSharedScope("guest-moment")).toBe(false);
    expect(isAllowedSharedScope("housekeeping-today")).toBe(false);
    expect(isAllowedSharedScope("frontdesk-late-checkout-today")).toBe(false);
    expect(isAllowedSharedScope("hostelworld-reputation:8335835769864192")).toBe(false);
    expect(scopePermission("guest-moments")).toBe("GUEST_MOMENTS_VIEW");
    expect(scopePermission("bar-inventory-standard","READ")).toBe("BAR_STOCK_VIEW");
    expect(scopePermission("bar-inventory-standard","WRITE")).toBe("BAR_STANDARDS_EDIT");
    expect(scopePermission("housekeeping-2026-09-05")).toBe("HOUSEKEEPING_VIEW");
    expect(scopePermission("frontdesk-late-checkout-2026-09-05","READ")).toBe("DEPARTURES_VIEW");
    expect(scopePermission("frontdesk-late-checkout-2026-09-05","WRITE")).toBe("LATE_CHECKOUT_APPROVE");
  });
  it("uses the Guest Moments permission for the central guest-moments scope",()=>{expect(scopePermission("guest-moments")).toBe("GUEST_MOMENTS_VIEW");expect(hasPermission(profile("Reception"),"GUEST_MOMENTS_VIEW")).toBe(true);});
  it("keeps late-checkout state central and permissioned",()=>{expect(hasPermission(profile("Reception"),"DEPARTURES_VIEW")).toBe(true);expect(hasPermission(profile("Reception"),"LATE_CHECKOUT_APPROVE")).toBe(true);expect(hasPermission(profile("Cleaning"),"LATE_CHECKOUT_APPROVE")).toBe(false);});
  it("projects house state by role",()=>{const state={rooms:{"room-24":"READY"},tasks:[{id:"1"}],guestCases:[{id:"g1"}],payments:[{id:"p1"}],auditTrail:[{id:"a1"}],developmentTaskArchive:[{operatingDate:"2026-09-04",tasks:[]}]};const visible=projectHouseState(state,profile("Cleaning")) as Record<string,unknown>;expect(visible.rooms).toBeDefined();expect(visible.tasks).toBeDefined();expect(visible.guestCases).toBeUndefined();expect(visible.payments).toBeUndefined();expect(visible.auditTrail).toBeUndefined();expect(visible.developmentTaskArchive).toBeUndefined();});
  it("allows SYSTEM_MEMORY to read development archive but keeps archive server-owned",()=>{
    const memoryProfile:AccessProfile={id:"memory",label:"memory",mode:"USER",permissions:["SYSTEM_MEMORY"],properties:["8335835769864192"]};
    const current={developmentTaskArchive:[{operatingDate:"2026-09-04",tasks:[{id:"old"}]}],auditTrail:[]};
    expect((projectHouseState(current,memoryProfile) as Record<string,unknown>).developmentTaskArchive).toEqual(current.developmentTaskArchive);
    const result=mergeAuthorizedHouseState(current,{developmentTaskArchive:[]},memoryProfile);
    expect((result.state as Record<string,unknown>).developmentTaskArchive).toEqual(current.developmentTaskArchive);
    expect(result.deniedKeys).toContain("developmentTaskArchive");
  });
  it("preserves unauthorized fields when a scoped user writes",()=>{const current={rooms:{"room-24":"CLEANING"},tasks:[],payments:[{id:"p1",amount:100}]};const submitted={rooms:{"room-24":"READY"},tasks:[],payments:[]};const result=mergeAuthorizedHouseState(current,submitted,profile("Cleaning"));expect((result.state as Record<string,unknown>).payments).toEqual(current.payments);expect((result.state as Record<string,unknown>).rooms).toEqual(current.rooms);expect(result.deniedKeys).toContain("payments");expect(result.deniedKeys).toContain("rooms");expect(result.changedKeys).not.toContain("rooms");});
 it("even ALL cannot rewrite or remove canonical case history through generic shared state",()=>{const current={guestCases:[{id:"GI-1",lifecycleVersion:5}],rooms:{}};expect(mergeAuthorizedHouseState(current,{guestCases:[]},masterAccessProfile).deniedKeys).toEqual(["guestCases"]);expect(mergeAuthorizedHouseState(current,{rooms:{}},masterAccessProfile).state.guestCases).toEqual(current.guestCases);});

});
