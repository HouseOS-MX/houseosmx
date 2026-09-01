import {describe,expect,it} from "vitest";
import {
  frontDeskManualChecklists,
  frontDeskManualKnowledge,
  frontDeskManualMessages,
  frontDeskManualSource,
  frontDeskManualStandards,
  frontDeskManualTraining,
  frontDeskPolicyReview,
} from "@/config/properties/apapacho-front-desk-manual";

const allText=()=>JSON.stringify({frontDeskManualSource,frontDeskManualChecklists,frontDeskManualKnowledge,frontDeskManualMessages,frontDeskManualStandards,frontDeskManualTraining,frontDeskPolicyReview});

describe("Front Desk manual operating pack",()=>{
  it("keeps manual-derived policy candidates non-executable until reviewed",()=>{
    expect(frontDeskManualStandards.length).toBeGreaterThan(5);
    for(const standard of frontDeskManualStandards){
      expect(standard.status).toBe("DRAFT");
      expect(standard.execution).toBeUndefined();
    }
  });

  it("does not revive the legacy occupancy/upgrade rule as current policy",()=>{
    const revenue=frontDeskPolicyReview.find(item=>item.id==="fd-review-revenue-nearterm");
    const upgrade=frontDeskPolicyReview.find(item=>item.id==="fd-review-upgrade");
    expect(revenue?.disposition).toBe("SUPERSEDED");
    expect(upgrade?.disposition).toBe("CANONICAL_ELSEWHERE");
  });

  it("explicitly rejects encoding review-risk no-show behavior",()=>{
    const row=frontDeskPolicyReview.find(item=>item.id==="fd-review-bad-review-noshow");
    expect(row?.disposition).toBe("DO_NOT_ENCODE");
    expect(row?.reason.toLowerCase()).toContain("operational truth");
  });

  it("keeps credentials out of the imported pack",()=>{
    const text=allText().toLowerCase();
    expect(text).not.toContain("hola1234");
    expect(text).not.toContain("disclamer124");
    expect(text).not.toContain("123456");
    expect(text).not.toContain("karla");
  });

  it("separates system-detectable work from human Front Desk checklists",()=>{
    const opening=frontDeskManualChecklists.find(item=>item.id==="cl-frontdesk-opening");
    const text=JSON.stringify(opening).toLowerCase();
    expect(text).not.toContain("send cleaning list");
    expect(text).not.toContain("upgrade from 8 to 6");
    expect(text).toContain("live front desk exceptions");
  });

  it("publishes only templates/training, not automatic guest or money mutations",()=>{
    expect(frontDeskManualChecklists.every(item=>item.status==="PUBLISHED")).toBe(true);
    expect(frontDeskManualTraining.status).toBe("PUBLISHED");
    expect(frontDeskManualMessages.some(item=>item.requiresApproval)).toBe(true);
  });

  it("uses unique IDs across every imported collection",()=>{
    const ids=[
      ...frontDeskManualChecklists.map(x=>x.id),
      ...frontDeskManualStandards.map(x=>x.id),
      frontDeskManualTraining.id,
      ...frontDeskManualMessages.map(x=>x.id),
      ...frontDeskManualKnowledge.map(x=>x.id),
      ...frontDeskPolicyReview.map(x=>x.id),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });
});
