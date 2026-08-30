import {describe,expect,it} from "vitest";
import {verifyCanonicalConsistency} from "@/server/data-consistency";

const base={
  pms:{date:"2026-08-29",asOf:"2026-08-29T18:00:00Z",counts:{occupancyPct:81.97,bookedUnits:100,availableUnits:122,arrivals:14,departures:11}},
  finance:{date:"2026-08-29",operations:{occupancyPct:81.97,bookedUnits:100,availableUnits:122}},
  guests:{date:"2026-08-29"},
  operations:{date:"2026-08-29",asOf:"2026-08-29T18:00:00Z",counts:{arrivals:14,departures:11}},
};

describe("cross-module canonical consistency",()=>{
  it("passes when modules derive from the same snapshot",()=>{const result=verifyCanonicalConsistency(base);expect(result.consistent).toBe(true);expect(result.summary.failed).toBe(0);});
  it("identifies divergent occupancy instead of silently accepting it",()=>{const result=verifyCanonicalConsistency({...base,finance:{...base.finance,operations:{...base.finance.operations,occupancyPct:77}}});expect(result.consistent).toBe(false);expect(result.checks.find(check=>check.key==="occupancy")?.ok).toBe(false);});
});
