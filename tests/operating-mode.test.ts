import {describe,expect,it} from "vitest";
import {defaultOperatingModeState,normalizeOperatingModeState,transitionOperatingMode} from "@/domain/operating-mode";

const propertyId="8335835769864192";

describe("House OS operating mode",()=>{
  it("defaults an unconfigured property to DEVELOPMENT",()=>{
    expect(defaultOperatingModeState(propertyId)).toMatchObject({propertyId,mode:"DEVELOPMENT",history:[]});
    expect(normalizeOperatingModeState(null,propertyId).mode).toBe("DEVELOPMENT");
  });
  it("records mode transitions without rewriting history",()=>{
    const initial=defaultOperatingModeState(propertyId);
    const pilot=transitionOperatingMode(initial,"PILOT","Mario","Begin controlled field pilot","2026-09-05T10:00:00.000Z");
    const live=transitionOperatingMode(pilot,"LIVE","Mario","Operating loops accepted","2026-09-12T10:00:00.000Z");
    expect(live.mode).toBe("LIVE");
    expect(live.history).toHaveLength(2);
    expect(live.history[0]).toMatchObject({from:"PILOT",to:"LIVE",reason:"Operating loops accepted"});
    expect(live.history[1]).toMatchObject({from:"DEVELOPMENT",to:"PILOT",reason:"Begin controlled field pilot"});
  });
  it("requires a reason for a real mode change",()=>{
    expect(()=>transitionOperatingMode(defaultOperatingModeState(propertyId),"PILOT","Mario","   ")).toThrow(/reason is required/i);
  });
});
