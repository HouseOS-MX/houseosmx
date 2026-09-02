import {describe,expect,it} from "vitest";
import {birthdayDateWithinStay,isCurrentInHouseGuest} from "@/server/cloudbeds-guest-intelligence";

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

describe("Cloudbeds current in-house filtering",()=>{
  const date="2026-09-01";

  it("rejects stale checked-in records whose checkout date is already past",()=>{
    expect(isCurrentInHouseGuest({status:"checked_in",checkIn:"2026-06-28",checkOut:"2026-07-01"},date)).toBe(false);
  });

  it("keeps a checked-in guest departing today",()=>{
    expect(isCurrentInHouseGuest({status:"checked_in",checkIn:"2026-08-29",checkOut:"2026-09-01"},date)).toBe(true);
  });

  it("keeps a checked-in guest whose stay spans today",()=>{
    expect(isCurrentInHouseGuest({status:"checked_in",checkIn:"2026-08-31",checkOut:"2026-09-03"},date)).toBe(true);
  });

  it("rejects an impossible future check-in even if Cloudbeds labels it checked in",()=>{
    expect(isCurrentInHouseGuest({status:"checked_in",checkIn:"2026-09-02",checkOut:"2026-09-04"},date)).toBe(false);
  });

  it("rejects records that are not actually checked in",()=>{
    expect(isCurrentInHouseGuest({status:"confirmed",checkIn:"2026-08-31",checkOut:"2026-09-03"},date)).toBe(false);
  });
});
