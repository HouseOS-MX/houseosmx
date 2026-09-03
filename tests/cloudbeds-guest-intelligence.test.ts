import {describe,expect,it} from "vitest";
import {birthdayDateWithinStay,isCurrentInHouseGuest,summarizeGuestNationalities,summarizeStayHistoryForCurrent} from "@/server/cloudbeds-guest-intelligence";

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

describe("Cloudbeds nationality aggregation",()=>{
  it("counts current guest nationalities and preserves unknown guests",()=>{
    expect(summarizeGuestNationalities([
      {nationalityCode:"MX",nationalityName:"Mexico"},
      {nationalityCode:"DE",nationalityName:"Germany"},
      {nationalityCode:"MX",nationalityName:"Mexico"},
      {nationalityCode:null,nationalityName:null},
    ])).toEqual({
      countries:[{code:"MX",name:"Mexico",count:2},{code:"DE",name:"Germany",count:1}],
      representedGuests:3,
      unknownGuests:1,
      totalGuests:4,
    });
  });
});

describe("Cloudbeds returning guest history",()=>{
  it("does not treat a future reservation as a previous stay",()=>{
    const result=summarizeStayHistoryForCurrent([
      {reservationID:"current",checkIn:"2026-09-02",checkOut:"2026-09-08",status:"checked_in"},
      {reservationID:"future",checkIn:"2026-09-04",checkOut:"2026-09-06",status:"confirmed"},
    ],{reservationID:"current",checkIn:"2026-09-02"},"2026-09-02");
    expect(result).toEqual({stayCount:1,returning:false,lastStayDate:null});
  });

  it("counts only stays that actually ended before the current stay",()=>{
    const result=summarizeStayHistoryForCurrent([
      {reservationID:"future",checkIn:"2026-09-12",checkOut:"2026-09-14",status:"confirmed"},
      {reservationID:"current",checkIn:"2026-09-02",checkOut:"2026-09-08",status:"checked_in"},
      {reservationID:"prior",checkIn:"2026-03-10",checkOut:"2026-03-13",status:"checked_out"},
    ],{reservationID:"current",checkIn:"2026-09-02"},"2026-09-02");
    expect(result).toEqual({stayCount:2,returning:true,lastStayDate:"2026-03-10"});
  });

  it("does not call an overlapping reservation a previous stay",()=>{
    const result=summarizeStayHistoryForCurrent([
      {reservationID:"current",checkIn:"2026-09-02",checkOut:"2026-09-08",status:"checked_in"},
      {reservationID:"overlap",checkIn:"2026-08-31",checkOut:"2026-09-04",status:"checked_in"},
    ],{reservationID:"current",checkIn:"2026-09-02"},"2026-09-02");
    expect(result).toEqual({stayCount:1,returning:false,lastStayDate:null});
  });
});