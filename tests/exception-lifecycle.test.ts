import {describe,expect,it} from "vitest";
import {exceptionAffectsHouseState,exceptionEffectiveDate,exceptionTemporalScope} from "../src/domain/exception-lifecycle";
import type {OperationalException} from "../src/domain/types";

const base:OperationalException={
  id:"EX-1",
  kind:"ROSTER_GAP",
  title:"Roster gap · Night",
  detail:"No published Night assignment exists on the operating date · 2026-08-14.",
  sourceRef:"roster-gap-night-2026-08-14",
  owner:"Management",
  outcome:"Night has a named published assignment for 2026-08-14.",
  deadline:"Before operating window",
  severity:"CRITICAL",
  status:"OPEN",
  createdAt:"2026-08-14T12:00:00.000Z",
};

describe("exception lifecycle",()=>{
  it("treats roster gaps as operating-day conditions",()=>{
    expect(exceptionTemporalScope(base)).toBe("OPERATING_DAY");
    expect(exceptionEffectiveDate(base)).toBe("2026-08-14");
  });

  it("keeps a same-day roster gap in the live House State",()=>{
    expect(exceptionAffectsHouseState(base,"2026-08-14")).toBe(true);
  });

  it("keeps an old unresolved roster gap in history but removes it from today's House State",()=>{
    expect(exceptionAffectsHouseState(base,"2026-09-01")).toBe(false);
  });

  it("keeps persistent unresolved conditions active across operating days",()=>{
    const persistent:OperationalException={...base,id:"EX-2",kind:"ROOM",title:"Room blocked",detail:"Physical room remains blocked",sourceRef:"room-23",outcome:"Room verified safe",deadline:"Until verified"};
    expect(exceptionTemporalScope(persistent)).toBe("PERSISTENT");
    expect(exceptionAffectsHouseState(persistent,"2026-09-01")).toBe(true);
  });

  it("does not hide an undated roster gap because its effective day is unknown",()=>{
    const undated:OperationalException={...base,id:"EX-3",detail:"No published Night assignment exists.",sourceRef:"roster-gap-night",outcome:"Night has a named published assignment."};
    expect(exceptionEffectiveDate(undated)).toBeNull();
    expect(exceptionAffectsHouseState(undated,"2026-09-01")).toBe(true);
  });

  it("never lets resolved exceptions influence live House State",()=>{
    expect(exceptionAffectsHouseState({...base,status:"RESOLVED"},"2026-08-14")).toBe(false);
  });
});
