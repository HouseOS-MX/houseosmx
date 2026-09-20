import {describe,expect,it} from "vitest";
import {barSourceHasUsableValues,barSourceIsClosed,resolveBarSourceState,type BarSourceState} from "@/domain/bar-source-state";

const base={serviceDate:"2026-09-19",today:"2026-09-20",hasValues:true};

describe("Bar shared source-state lifecycle",()=>{
 it("marks a complete current-day provider read LIVE",()=>expect(resolveBarSourceState({...base,serviceDate:"2026-09-20",latestRefreshSucceeded:true,latestRefreshComplete:true})).toBe("LIVE"));
 it("does not call a truncated current-day read live",()=>expect(resolveBarSourceState({...base,serviceDate:"2026-09-20",latestRefreshSucceeded:true,latestRefreshComplete:false})).toBe("INCOMPLETE"));
 it("marks an archive-confirmed date CLOSED",()=>expect(resolveBarSourceState({...base,archiveConfirmed:true})).toBe("CLOSED"));
 it("marks the Sep 19 retained snapshot PROVISIONAL while its archive is late",()=>expect(resolveBarSourceState({...base,latestRefreshSucceeded:true,retainedSnapshot:true})).toBe("PROVISIONAL"));
 it("upgrades Sep 19 to CLOSED when the archive arrives",()=>expect(resolveBarSourceState({...base,archiveConfirmed:true,retainedSnapshot:true})).toBe("CLOSED"));
 it("preserves usable values as LAST CONFIRMED after a failed refresh",()=>expect(resolveBarSourceState({...base,latestRefreshSucceeded:false,retainedSnapshot:true})).toBe("LAST CONFIRMED"));
 it("marks a failed source with no values UNAVAILABLE",()=>expect(resolveBarSourceState({...base,hasValues:false,sourceAvailable:false,latestRefreshSucceeded:false})).toBe("UNAVAILABLE"));
 it("marks missing coverage with no trustworthy values INCOMPLETE",()=>expect(resolveBarSourceState({...base,hasValues:false,latestRefreshSucceeded:true})).toBe("INCOMPLETE"));
 it("does not promote values without retained or archive evidence",()=>expect(resolveBarSourceState({...base,latestRefreshSucceeded:true,retainedSnapshot:false})).toBe("LAST CONFIRMED"));
 it("treats a confirmed zero as usable source truth",()=>expect(resolveBarSourceState({...base,hasValues:true,archiveConfirmed:true})).toBe("CLOSED"));
 it("keeps every usable state visible",()=>expect((["LIVE","PROVISIONAL","CLOSED","LAST CONFIRMED"] as BarSourceState[]).every(barSourceHasUsableValues)).toBe(true));
 it("uses only CLOSED for closed-day averages",()=>{expect(barSourceIsClosed("CLOSED")).toBe(true);expect(barSourceIsClosed("PROVISIONAL")).toBe(false);expect(barSourceIsClosed("LAST CONFIRMED")).toBe(false)});
});
