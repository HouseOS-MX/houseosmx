import {describe,expect,it} from "vitest";
import {retiredDeskCase,retiredDeskRecord} from "@/domain/automatic-desk-alerts";
import {newNoShowCaseControl,noShowObservationDetail} from "@/domain/front-desk-no-show";
import type {Requirement} from "@/domain/requirement";
import type {GuestCase} from "@/domain/types";

describe("retired staff alerts",()=>{
  it.each(["2026-09-10","2026-12-05","2026-12-06"])("excludes the same source families on %s and preserves physical turnover",day=>{
    const tracked=(source:Requirement["source"],sourceRef:string)=>retiredDeskRecord({source,sourceRef,policy:{source:"SOURCE_TRUTH"} as Requirement["policy"]});
    for(const ref of [`arrival-ready-${day}-unit`,`departure-reconcile-${day}-unit`,`capacity:${day}:PROPERTY:cycle:1`])expect(tracked("CLOUDBEDS",ref)).toBe(true);
    expect(tracked("GUEST",`FD-AUTO-LATE-${day}-stay:unit`)).toBe(true);
    expect(tracked("GUEST","FD-AUTO-NOSHOW-stay")).toBe(true);
    expect(tracked("GUEST","staff-complaint")).toBe(false);
    expect(tracked("CLOUDBEDS",`turnover-${day}-unit`)).toBe(false);
  });
  it("omits an automatic no-show in either state and keeps a separate staff obligation",()=>{
    const control=newNoShowCaseControl({reservationID:"synthetic",guestName:"Test",detectionKind:"EXPLICIT_NO_SHOW",path:"ONE_NIGHT",nights:1,checkIn:"2026-12-01",checkOut:"2026-12-02",sourceStatus:"no_show",operatingDate:"2026-12-05",observedAt:"2026-12-05T18:00:00Z"});
    const row={id:"FD-AUTO-NOSHOW-synthetic",category:"No-show",status:"OPEN",severity:"medium",immediateAction:"AUTO_DETECTED · No-show",detail:noShowObservationDetail(control),noShow:control} as GuestCase;
    expect(retiredDeskCase(row)).toBe(true);
    expect(retiredDeskCase({...row,status:"RESOLVED"})).toBe(true);
    expect(retiredDeskCase({...row,followUpNote:"Guest requested a callback"})).toBe(false);
    expect(retiredDeskCase({...row,detail:"Guest requested a callback"})).toBe(false);
  });
});
