import {describe,expect,it} from "vitest";
import {buildGuestDataCompletenessRequirement,calculateGuestDataCoverage,guestDataHasGap} from "@/server/guest-data-completeness-control";
import type {Requirement} from "@/domain/requirement";

const guest=(id:string,birthDate:string|null,status="checked_in")=>({guestID:id,reservationID:`r-${id}`,guestName:id,birthDate,checkIn:"2026-09-01",checkOut:"2026-09-04",status,birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null});

describe("guest data completeness coverage",()=>{
  it("uses PMS headcount as the denominator and exposes missing profiles, country and observable DOB separately",()=>{
    const coverage=calculateGuestDataCoverage({
      expectedGuests:5,
      guests:[guest("a","1990-01-01"),guest("b",null),guest("c","1992-03-04"),guest("future",null,"confirmed")],
      nationalities:{countries:[{code:"US",name:"United States",count:2},{code:"MX",name:"Mexico",count:1}],representedGuests:3,unknownGuests:0,totalGuests:3},
    });
    expect(coverage).toEqual({expectedGuests:5,profileRecords:3,profileMissing:2,countryKnown:3,countryUnknown:2,dobKnown:2,dobUnknown:3,dobCoverageStatus:"AVAILABLE",birthdayAlertsComplete:false});
  });

  it("marks DOB coverage unavailable instead of accusing Front Desk when the feed exposes no DOB values",()=>{
    const coverage=calculateGuestDataCoverage({
      expectedGuests:2,
      guests:[guest("a",null),guest("b",null)],
      nationalities:{countries:[{code:"US",name:"United States",count:1},{code:"MX",name:"Mexico",count:1}],representedGuests:2,unknownGuests:0,totalGuests:2},
    });
    expect(coverage.dobKnown).toBe(0);
    expect(coverage.dobUnknown).toBeNull();
    expect(coverage.dobCoverageStatus).toBe("UNAVAILABLE");
    expect(coverage.birthdayAlertsComplete).toBeNull();
    expect(guestDataHasGap(coverage)).toBe(false);
  });
});

describe("guest data completeness requirement",()=>{
  const gap={expectedGuests:5,profileRecords:3,profileMissing:2,countryKnown:3,countryUnknown:2,dobKnown:2,dobUnknown:3,dobCoverageStatus:"AVAILABLE" as const,birthdayAlertsComplete:false};
  const complete={expectedGuests:5,profileRecords:5,profileMissing:0,countryKnown:5,countryUnknown:0,dobKnown:5,dobUnknown:0,dobCoverageStatus:"AVAILABLE" as const,birthdayAlertsComplete:true};

  it("creates Front Desk work with target zero and system verification when a gap exists",()=>{
    const requirement=buildGuestDataCompletenessRequirement("2026-09-03",gap);
    expect(requirement?.status).toBe("OPEN");
    expect(requirement?.ownerFunction).toBe("Front Desk");
    expect(requirement?.policy.verificationPolicy).toBe("SYSTEM · CLOUDBEDS");
    expect(requirement?.sourceRef).toBe("guest-data-completeness:2026-09-03");
    expect(requirement?.observation).toContain("2 unknown countries");
    expect(requirement?.observation).toContain("3 missing DOB");
  });

  it("does not create noise on a clean day when no requirement existed",()=>{
    expect(buildGuestDataCompletenessRequirement("2026-09-03",complete)).toBeNull();
  });

  it("auto-verifies an existing requirement when Cloudbeds reaches zero missing",()=>{
    const existing=buildGuestDataCompletenessRequirement("2026-09-03",gap) as Requirement;
    const closed=buildGuestDataCompletenessRequirement("2026-09-03",complete,existing);
    expect(closed?.id).toBe(existing.id);
    expect(closed?.status).toBe("VERIFIED");
    expect(closed?.verification?.verifiedBy).toBe("SYSTEM · Cloudbeds source truth");
  });

  it("reopens the same daily control if the data gap returns",()=>{
    const opened=buildGuestDataCompletenessRequirement("2026-09-03",gap) as Requirement;
    const closed=buildGuestDataCompletenessRequirement("2026-09-03",complete,opened) as Requirement;
    const reopened=buildGuestDataCompletenessRequirement("2026-09-03",gap,closed);
    expect(reopened?.id).toBe(opened.id);
    expect(reopened?.status).toBe("OPEN");
    expect(reopened?.verification).toBeUndefined();
  });
});
