import {beforeEach,describe,expect,it,vi} from "vitest";

const {permission,reputation,control,financial}=vi.hoisted(()=>({permission:vi.fn(),reputation:vi.fn(),control:vi.fn(),financial:vi.fn()}));
vi.mock("@/server/access-control",()=>({userHasPermissionResolved:permission}));
vi.mock("@/server/hostelworld-reputation",()=>({readHostelworldReputation:reputation}));
vi.mock("@/server/control-engine",()=>({getRetainedControlQueue:control}));
vi.mock("@/server/overview-financial-pulse",()=>({getOverviewFinancialPulse:financial}));

import {getSecondaryManagementAlerts} from "@/server/management-alerts";

describe("management alert secondary-source loading",()=>{
  beforeEach(()=>{vi.clearAllMocks();permission.mockResolvedValue(true);reputation.mockResolvedValue({state:{propertyId:"8335835769864192"},freshness:"CURRENT",latest:{observedDate:"2026-09-14",rating:9.4,reviewCount:1243}});control.mockResolvedValue({items:[],guestConduct:[]});});
  it("does not recompute the Overview financial pulse",async()=>{
    const result=await getSecondaryManagementAlerts({id:"U1"} as any);
    expect(result.ok).toBe(true);
    expect(financial).not.toHaveBeenCalled();
    expect(reputation).toHaveBeenCalledTimes(1);
    expect(control).toHaveBeenCalledTimes(1);
    expect(control).toHaveBeenCalledWith({forManagementAlerts:true});
    expect(permission).toHaveBeenCalledTimes(2);
  });
});
