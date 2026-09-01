import {describe,expect,it} from "vitest";
import {operatingWeek} from "@/domain/operating-week";

describe("operatingWeek",()=>{
  it("uses Monday through Sunday and returns the ISO week number",()=>{
    expect(operatingWeek("2026-09-01")).toEqual({weekNumber:36,weekYear:2026,monday:"2026-08-31",sunday:"2026-09-06",label:"WEEK 36 · MON 31 AUG → SUN 06 SEP"});
  });

  it("handles an ISO week that crosses a calendar year",()=>{
    const week=operatingWeek("2027-01-01");
    expect(week.weekNumber).toBe(53);
    expect(week.weekYear).toBe(2026);
    expect(week.monday).toBe("2026-12-28");
    expect(week.sunday).toBe("2027-01-03");
  });
});
