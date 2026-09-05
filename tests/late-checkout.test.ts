import {describe,expect,it} from "vitest";
import {formatLateCheckoutMinute,lateCheckoutDisposition,normalizeLateCheckoutControlState,normalizeLateCheckoutState,parseLateCheckoutMinute} from "@/domain/late-checkout";

describe("late checkout operating control",()=>{
  it("normalizes an authorized approval into canonical 24-hour time",()=>{
    const state=normalizeLateCheckoutState({"R-1":{reservationID:"R-1",guestName:"Guest",checkoutTime:"13:30",approvedBy:"GM",approvedAt:"2026-09-05T12:00:00.000Z"}});
    expect(state["R-1"].checkoutMinute).toBe(810);
    expect(state["R-1"].checkoutTime).toBe("13:30");
    expect(lateCheckoutDisposition(state["R-1"],809)).toBe("ACTIVE");
    expect(lateCheckoutDisposition(state["R-1"],810)).toBe("EXPIRED");
  });

  it("preserves contact-only departure history without treating it as an approved late checkout",()=>{
    const raw={"R-1":{reservationID:"R-1",guestName:"Guest",contactAt:"2026-09-05T12:01:00.000Z",contactBy:"Front Desk",contactNote:"Knocked and called"}};
    expect(normalizeLateCheckoutControlState(raw)["R-1"].contactNote).toBe("Knocked and called");
    expect(normalizeLateCheckoutState(raw)["R-1"]).toBeUndefined();
  });

  it("rejects invalid clock values",()=>{
    expect(parseLateCheckoutMinute("25:00")).toBeNull();
    expect(parseLateCheckoutMinute("13:60")).toBeNull();
    expect(parseLateCheckoutMinute("not-a-time")).toBeNull();
    expect(formatLateCheckoutMinute(810)).toBe("13:30");
  });
});
