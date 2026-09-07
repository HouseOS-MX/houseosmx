import {describe,it,expect,vi} from "vitest";
const mocks=vi.hoisted(()=>({daily:vi.fn()}));
vi.mock("@/server/financial-history",()=>({getDailyFinancialFact:mocks.daily}));
import {getFinancialPeriod} from "@/server/financial-period";
import {buildDailyFinancialFact} from "@/domain/financial";
describe("financial source labels",()=>{
 it.each(["LIVE","UNAVAILABLE","AUTH_REQUIRED"] as const)("does not upgrade a stale %s source",async status=>{const data=buildDailyFinancialFact({property:{id:"p",name:"Test"},date:"2026-09-06",asOf:"2026-09-06T15:00:00Z",currency:"MXN",cloudbeds:null,parrot:null});data.sources.cloudbeds.status=status;data.sources.parrot.status=status;mocks.daily.mockResolvedValue({data,sync:{freshness:"STALE"}});const result=await getFinancialPeriod(data.date,data.date);expect(result.sources.cloudbeds.status).toBe(status==="LIVE"?"PARTIAL":status);expect(result.sources.parrot.status).toBe(status==="LIVE"?"PARTIAL":status);});
});

