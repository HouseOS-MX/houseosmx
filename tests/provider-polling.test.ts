import {describe,expect,it} from "vitest";
import {isProviderFailureStatus,ProviderPollBackoff,ProviderPollGate,PROVIDER_POLL_MAX_MS} from "@/lib/provider-polling";

describe("provider polling resilience",()=>{
  it("backs off exponentially, stays bounded, and resets after recovery",()=>{const state=new ProviderPollBackoff(()=>0);let now=0;expect(state.canRun(now)).toBe(true);expect(state.failed(now)).toBe(10_000);expect(state.canRun(9_999)).toBe(false);now=10_000;expect(state.failed(now)).toBe(20_000);now=30_000;expect(state.failed(now)).toBe(40_000);for(let index=0;index<10;index++)expect(state.failed(now)).toBeLessThanOrEqual(PROVIDER_POLL_MAX_MS);state.succeeded();expect(state.snapshot()).toEqual({failures:0,allowedAt:0});expect(state.canRun(now)).toBe(true);});
  it("adds bounded jitter and classifies only provider failures",()=>{const state=new ProviderPollBackoff(()=>1);expect(state.failed(0)).toBe(12_000);expect([502,503,504,522].every(isProviderFailureStatus)).toBe(true);expect([400,401,403,409,429,500].some(isProviderFailureStatus)).toBe(false);});
  it("reduces a five-minute outage from thirty poll attempts to five",()=>{const state=new ProviderPollBackoff(()=>0);let attempts=0;for(let now=0;now<300_000;now+=10_000)if(state.canRun(now)){attempts+=1;state.failed(now);}expect(attempts).toBe(5);});
  it("allows at most one same-tab poll while a request is pending",()=>{const gate=new ProviderPollGate(()=>0);expect(gate.tryStart(0)).toBe(true);for(let index=0;index<100;index++)expect(gate.tryStart(index)).toBe(false);gate.succeeded();expect(gate.tryStart(1)).toBe(true);gate.finished();});
});
