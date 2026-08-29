import { describe, expect, it } from "vitest";
import { calculateCashReconciliation, canTransitionTask, eventReadiness, resolveRoomState } from "../src/domain/rules";

 describe("House OS operating rules", () => {
  it("does not allow a task to jump from OPEN to VERIFIED", () => {
    expect(canTransitionTask("OPEN", "VERIFIED")).toBe(false);
  });

  it("requires submitted work to be verified or rejected", () => {
    expect(canTransitionTask("SUBMITTED", "VERIFIED")).toBe(true);
    expect(canTransitionTask("SUBMITTED", "REJECTED")).toBe(true);
  });

  it("calculates cash variance as released minus receipts and returned cash", () => {
    expect(calculateCashReconciliation(1500, 1120, 300).variance).toBe(80);
  });

  it("makes a blocker control event readiness", () => {
    expect(eventReadiness([
      { id: "1", title: "Venue", ownerRole: "MANAGER", state: "READY" },
      { id: "2", title: "Unsafe cable", ownerRole: "MAINTENANCE", state: "BLOCKER" },
    ])).toBe("BLOCKER");
  });

  it("prevents a cosmetic READY state from overriding containment", () => {
    expect(resolveRoomState(["READY", "BED_BUG_CONTAINMENT"])).toBe("BED_BUG_CONTAINMENT");
  });
});
