import {describe,expect,it} from "vitest";
import {beginBarInventoryDraft,emptyBarInventoryStandardState,evaluateBarInventoryStatus,publishBarInventoryDraft,setBarInventoryDraftThreshold} from "../src/domain/bar-inventory-standard";

const input={supplyUuid:"supply-corona",supplyId:"PARROT-1",name:"Corona",unitLabel:"case",minimum:3,ideal:5};

describe("bar inventory standard",()=>{
  it("keeps positive stock without a published threshold unclassified",()=>{
    expect(evaluateBarInventoryStatus(4)).toBe("THRESHOLDS_NOT_SET");
  });

  it("treats zero and negative stock as source-truth exceptions even without thresholds",()=>{
    expect(evaluateBarInventoryStatus(0)).toBe("OUT");
    expect(evaluateBarInventoryStatus(-1)).toBe("NEGATIVE");
  });

  it("evaluates minimum and PAR from the published House OS threshold",()=>{
    const threshold={...input,updatedAt:"2026-09-02T04:00:00.000Z"};
    expect(evaluateBarInventoryStatus(2,threshold)).toBe("BELOW_MIN");
    expect(evaluateBarInventoryStatus(4,threshold)).toBe("BELOW_IDEAL");
    expect(evaluateBarInventoryStatus(5,threshold)).toBe("OK");
  });

  it("rejects a PAR below the minimum",()=>{
    const result=setBarInventoryDraftThreshold(emptyBarInventoryStandardState,{...input,minimum:6,ideal:5},"2026-09-02T04:00:00.000Z");
    expect(result.ok).toBe(false);
  });

  it("publishes versioned policy and preserves prior published history",()=>{
    const now="2026-09-02T04:00:00.000Z";
    const draft=beginBarInventoryDraft(emptyBarInventoryStandardState,now);
    const saved=setBarInventoryDraftThreshold(draft,input,now);expect(saved.ok).toBe(true);if(!saved.ok)return;
    const first=publishBarInventoryDraft(saved.state,"Mario",now);expect(first.ok).toBe(true);if(!first.ok)return;
    expect(first.state.published?.version).toBe(1);
    expect(first.state.published?.status).toBe("PUBLISHED");
    expect(first.state.draft).toBeNull();

    const secondDraft=beginBarInventoryDraft(first.state,"2026-09-03T04:00:00.000Z");
    const changed=setBarInventoryDraftThreshold(secondDraft,{...input,minimum:4,ideal:7},"2026-09-03T04:01:00.000Z");expect(changed.ok).toBe(true);if(!changed.ok)return;
    const second=publishBarInventoryDraft(changed.state,"Mario","2026-09-03T04:02:00.000Z");expect(second.ok).toBe(true);if(!second.ok)return;
    expect(second.state.published?.version).toBe(2);
    expect(second.state.published?.thresholds[0].ideal).toBe(7);
    expect(second.state.history[0].version).toBe(1);
    expect(second.state.history[0].thresholds[0].ideal).toBe(5);
  });
});
