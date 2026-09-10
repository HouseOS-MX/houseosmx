import {describe,expect,it} from "vitest";
import {isClosedParrotSnapshot,mexicoCalendarDate} from "@/server/parrot-date-coverage";

describe("Parrot closed-day cache coverage",()=>{
  it("rejects a same-day intraday snapshot after the calendar date closes",()=>{
    const now=new Date("2026-09-10T10:45:00Z");
    expect(isClosedParrotSnapshot("2026-09-09","2026-09-10T00:59:54.296Z",now)).toBe(false);
  });

  it("accepts a closed-day snapshot captured after midnight in Mexico City",()=>{
    const now=new Date("2026-09-10T10:45:00Z");
    expect(isClosedParrotSnapshot("2026-09-09","2026-09-10T06:00:01Z",now)).toBe(true);
  });

  it("never treats a current calendar-day snapshot as closed-day coverage",()=>{
    const now=new Date("2026-09-10T10:45:00Z");
    expect(isClosedParrotSnapshot("2026-09-10","2026-09-10T10:44:00Z",now)).toBe(false);
  });

  it("uses Mexico City calendar dates at the UTC boundary",()=>{
    expect(mexicoCalendarDate("2026-09-10T00:59:54.296Z")).toBe("2026-09-09");
    expect(mexicoCalendarDate("2026-09-10T06:00:01Z")).toBe("2026-09-10");
  });
});
