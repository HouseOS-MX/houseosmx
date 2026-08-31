import {describe,expect,it} from "vitest";
import {birthdayDateWithinStay} from "@/server/cloudbeds-guest-intelligence";

describe("Cloudbeds birthday horizon",()=>{
  it("finds a birthday that occurs during a future stay inside the seven-day window",()=>{
    expect(birthdayDateWithinStay("1992-09-03","2026-09-02","2026-09-05","2026-08-31","2026-09-06")).toBe("2026-09-03");
  });

  it("does not flag a birthday that occurs before the guest arrives",()=>{
    expect(birthdayDateWithinStay("1992-09-01","2026-09-02","2026-09-05","2026-08-31","2026-09-06")).toBeNull();
  });

  it("does not flag a birthday after the guest has checked out",()=>{
    expect(birthdayDateWithinStay("1992-09-05","2026-09-01","2026-09-04","2026-08-31","2026-09-06")).toBeNull();
  });

  it("handles a seven-day horizon that crosses into a new year",()=>{
    expect(birthdayDateWithinStay("1990-01-02","2026-12-30","2027-01-04","2026-12-29","2027-01-04")).toBe("2027-01-02");
  });
});
