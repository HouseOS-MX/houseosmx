import {describe,expect,it} from "vitest";
import {approvalNeedsEscalation,approveApproval,createApproval,currentApprovalAuthority,escalateApproval,markApprovalPending} from "@/domain/approval";

const base=()=>createApproval({
  id:"approval-1",
  propertyId:"8335835769864192",
  policyKey:"TEST",
  dedupeKey:"test:1",
  subjectType:"GUEST_RECOVERY",
  subjectId:"case-1",
  requiredDecision:"Approve MXN 1200 recovery gesture",
  impact:"Guest recovery cannot proceed without authority.",
  amount:1200,
  recommendedAction:"Approve the proposed recovery.",
  noDecisionConsequence:"Recovery remains blocked and guest impact may worsen.",
  requestedBy:{id:"staff-1",name:"Front Desk"},
  requestedAt:"2026-09-05T10:00:00.000Z",
  dueAt:"2026-09-05T10:10:00.000Z",
  authorityChain:[
    {label:"General Manager",permission:"MONEY_CONTROL",position:"General Manager"},
    {label:"Owner",permission:"MONEY_CONTROL",position:"Owner"},
  ],
});

describe("Decision 54 approval lifecycle",()=>{
  it("never treats silence as approval",()=>{
    const pending=markApprovalPending(base(),{id:"staff-1",name:"Front Desk"},"2026-09-05T10:00:01.000Z");
    expect(pending.status).toBe("PENDING");
    expect(approvalNeedsEscalation(pending,"2026-09-05T10:11:00.000Z")).toBe(true);
    expect(pending.decidedAt).toBeUndefined();
  });

  it("escalates to the next approved authority without granting requester authority",()=>{
    const pending=markApprovalPending(base(),{id:"staff-1",name:"Front Desk"},"2026-09-05T10:00:01.000Z");
    const escalated=escalateApproval(pending,{id:"system",name:"House OS"},"2026-09-05T10:11:00.000Z","GM did not decide before the approved deadline.","2026-09-05T10:16:00.000Z");
    expect(escalated.status).toBe("ESCALATED");
    expect(escalated.authorityIndex).toBe(1);
    expect(currentApprovalAuthority(escalated)?.position).toBe("Owner");
    expect(escalated.decidedAt).toBeUndefined();
    expect(escalated.events.map(event=>event.type)).toEqual(["REQUESTED","PENDING","ESCALATED"]);
  });

  it("allows the escalated authority to make the final decision",()=>{
    const escalated=escalateApproval(markApprovalPending(base(),{id:"staff-1",name:"Front Desk"},"2026-09-05T10:00:01.000Z"),{id:"system",name:"House OS"},"2026-09-05T10:11:00.000Z",undefined,"2026-09-05T10:16:00.000Z");
    const approved=approveApproval(escalated,{id:"owner-1",name:"Owner"},"2026-09-05T10:12:00.000Z","Approved recovery.");
    expect(approved.status).toBe("APPROVED");
    expect(approved.decidedBy?.id).toBe("owner-1");
    expect(approved.events.at(-1)?.type).toBe("APPROVED");
  });

  it("does not invent an approval timeout when policy has no deadline",()=>{
    const noDeadline=createApproval({...base(),id:"approval-2",dedupeKey:"test:2",dueAt:null});
    expect(noDeadline.policyGap).toBe("APPROVAL_DEADLINE_UNDEFINED");
    expect(approvalNeedsEscalation(noDeadline,"2026-09-06T10:00:00.000Z")).toBe(false);
  });

  it("surfaces missing fallback instead of silently approving",()=>{
    const single=createApproval({...base(),id:"approval-3",dedupeKey:"test:3",authorityChain:[{label:"GM",permission:"MONEY_CONTROL",position:"General Manager"}]});
    const escalated=escalateApproval(single,{id:"system",name:"House OS"},"2026-09-05T10:11:00.000Z");
    expect(escalated.status).toBe("ESCALATED");
    expect(escalated.policyGap).toBe("AUTHORITY_FALLBACK_UNDEFINED");
    expect(escalated.decidedAt).toBeUndefined();
  });
});
