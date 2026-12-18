import {describe,expect,it} from "vitest";
import {buildGuestDataCompletenessRequirement,calculateGuestDataCoverage,guestDataHasGap} from "@/server/guest-data-completeness-control";
import type {Requirement} from "@/domain/requirement";

const guest=(id:string,birthDate:string|null,status="checked_in")=>({guestID:id,reservationID:`r-${id}`,guestName:id,birthDate,checkIn:"2026-09-01",checkOut:"2026-09-04",status,birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null});
const nationalities=(count:number)=>({countries:[],representedGuests:count,unknownGuests:0,totalGuests:count});

describe("guest data completeness coverage",()=>{
  it("checks the per-guest country union and keeps the raw counts separate",()=>{
    const input={expectedGuests:3,guests:["a","b","c"].map(id=>guest(id,"1990-01-01")),nationalities:nationalities(1),residenceCountries:nationalities(2)};
    const coverage=calculateGuestDataCoverage({...input,guestCountriesRepresented:{representedGuests:3}});
    expect(coverage).toMatchObject({countryKnown:3,countryUnknown:0,nationalityUnknown:2,residenceCountryUnknown:1});
    expect(guestDataHasGap(coverage)).toBe(false);
    expect(guestDataHasGap(calculateGuestDataCoverage({...input,guestCountriesRepresented:{representedGuests:2}}))).toBe(true);
    expect(guestDataHasGap(calculateGuestDataCoverage(input))).toBe(true);
  });
  it("uses PMS headcount as the denominator and exposes missing profiles, country and observable DOB separately",()=>{
    const coverage=calculateGuestDataCoverage({
      expectedGuests:5,
      guests:[guest("a","1990-01-01"),guest("b",null),guest("c","1992-03-04"),guest("future",null,"confirmed")],
      nationalities:{countries:[{code:"US",name:"United States",count:2},{code:"MX",name:"Mexico",count:1}],representedGuests:3,unknownGuests:0,totalGuests:3},
    });
    expect(coverage).toEqual({expectedGuests:5,profileRecords:3,profileMissing:2,populationComplete:false,countryKnown:3,countryUnknown:2,nationalityKnown:3,nationalityUnknown:2,nationalityConflict:0,nationalityIncomplete:0,residenceCountryKnown:0,residenceCountryUnknown:5,dobKnown:2,dobUnknown:null,dobCoverageStatus:"PARTIAL",birthdayAlertsComplete:false});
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

  it("reports 50 of 69 confirmed DOBs and 19 missing instead of profile-processing completeness",()=>{
    const guests=Array.from({length:69},(_,index)=>guest(String(index),index<50?"1990-01-01":null));
    const coverage=calculateGuestDataCoverage({expectedGuests:69,guests,nationalities:nationalities(69),dobSourceAvailable:true});
    expect(coverage).toMatchObject({expectedGuests:69,profileRecords:69,populationComplete:true,dobKnown:50,dobUnknown:19,birthdayAlertsComplete:false});
    expect(Math.round(coverage.dobKnown/coverage.expectedGuests*100)).toBe(72);
  });

  it("claims complete only when the full authoritative population has confirmed DOB evidence",()=>{
    const guests=Array.from({length:69},(_,index)=>guest(String(index),"1990-01-01"));
    const coverage=calculateGuestDataCoverage({expectedGuests:69,guests,nationalities:nationalities(69),dobSourceAvailable:true});
    expect(coverage).toMatchObject({populationComplete:true,dobKnown:69,dobUnknown:0,birthdayAlertsComplete:true});
  });

  it("keeps source completeness distinct from DOB completeness",()=>{
    const completePopulation=calculateGuestDataCoverage({expectedGuests:3,guests:[guest("a","1990-01-01"),guest("b",null),guest("c",null)],nationalities:nationalities(3),dobSourceAvailable:true});
    const incompletePopulation=calculateGuestDataCoverage({expectedGuests:3,guests:[guest("a","1990-01-01"),guest("b","1991-01-01")],nationalities:nationalities(3),dobSourceAvailable:true});
    expect(completePopulation).toMatchObject({populationComplete:true,profileRecords:3,dobKnown:1,dobUnknown:2,birthdayAlertsComplete:false});
    expect(incompletePopulation).toMatchObject({populationComplete:false,profileRecords:2,profileMissing:1,dobKnown:2,dobUnknown:null,dobCoverageStatus:"PARTIAL",birthdayAlertsComplete:false});
  });

  it("counts companion guests separately while deduplicating duplicate profile rows",()=>{
    const primary={...guest("primary","1990-01-01"),reservationID:"shared"};
    const companion={...guest("companion",null),reservationID:"shared"};
    const duplicate={...primary,birthDate:null};
    const coverage=calculateGuestDataCoverage({expectedGuests:2,guests:[primary,companion,duplicate],nationalities:nationalities(2),dobSourceAvailable:true});
    expect(coverage).toMatchObject({profileRecords:2,populationComplete:true,dobKnown:1,dobUnknown:1});
  });

  it("excludes an extension's authoritatively checked-out prior segment on handoff",()=>{
    const prior={...guest("old-segment","1990-01-01","checked_out"),guestName:"Same Guest",reservationID:"old",checkOut:"2026-09-20"};
    const current={...guest("new-segment","1990-01-01"),guestName:"Same Guest",reservationID:"new",checkIn:"2026-09-20",checkOut:"2026-09-25"};
    const coverage=calculateGuestDataCoverage({expectedGuests:1,guests:[prior,current],nationalities:nationalities(1),dobSourceAvailable:true,serviceDate:"2026-09-20"});
    expect(coverage).toMatchObject({profileRecords:1,populationComplete:true,dobKnown:1,dobUnknown:0,birthdayAlertsComplete:true});
  });

  it("reconciles the observed 69-guest day without using 59 reservations or 67 occupied units as the denominator",()=>{
    const active=[
      ...Array.from({length:45},(_,index)=>({...guest(`active-known-${index}`,"1990-01-01"),checkOut:"2026-09-25"})),
      ...Array.from({length:14},(_,index)=>({...guest(`active-missing-${index}`,null),checkOut:"2026-09-25"})),
    ];
    const priorSegments=[
      ...Array.from({length:31},(_,index)=>({...guest(`prior-known-${index}`,"1990-01-01","checked_out"),checkOut:"2026-09-20"})),
      ...Array.from({length:5},(_,index)=>({...guest(`prior-missing-${index}`,null,"checked_out"),checkOut:"2026-09-20"})),
    ];
    const coverage=calculateGuestDataCoverage({expectedGuests:69,guests:[...active,...priorSegments],nationalities:nationalities(69),dobSourceAvailable:true,serviceDate:"2026-09-20"});
    expect(coverage).toMatchObject({expectedGuests:69,profileRecords:59,profileMissing:10,populationComplete:false,dobKnown:45,dobUnknown:null,dobCoverageStatus:"PARTIAL",birthdayAlertsComplete:false});
    expect(Math.round(coverage.dobKnown/coverage.expectedGuests*100)).toBe(65);
  });

  it("does not let an overpopulated stale roster claim complete DOB coverage",()=>{
    const guests=[
      ...Array.from({length:76},(_,index)=>guest(`known-${index}`,"1990-01-01")),
      ...Array.from({length:19},(_,index)=>guest(`missing-${index}`,null)),
    ];
    const coverage=calculateGuestDataCoverage({expectedGuests:69,guests,nationalities:nationalities(69),dobSourceAvailable:true});
    expect(coverage).toMatchObject({profileRecords:69,populationComplete:false,dobKnown:69,dobUnknown:null,dobCoverageStatus:"PARTIAL",birthdayAlertsComplete:false});
  });
});

describe("guest data completeness requirement",()=>{
  const gap={expectedGuests:5,profileRecords:3,profileMissing:2,populationComplete:false,countryKnown:3,countryUnknown:2,dobKnown:2,dobUnknown:3,dobCoverageStatus:"AVAILABLE" as const,birthdayAlertsComplete:false};
  const complete={expectedGuests:5,profileRecords:5,profileMissing:0,populationComplete:true,countryKnown:5,countryUnknown:0,dobKnown:5,dobUnknown:0,dobCoverageStatus:"AVAILABLE" as const,birthdayAlertsComplete:true};

  it("creates Front Desk work with target zero and system verification when a gap exists",()=>{
    const requirement=buildGuestDataCompletenessRequirement("2026-09-03",gap);
    expect(requirement?.status).toBe("OPEN");
    expect(requirement?.ownerFunction).toBe("Front Desk");
    expect(requirement?.policy.verificationPolicy).toBe("SYSTEM · CLOUDBEDS");
    expect(requirement?.sourceRef).toBe("guest-data-completeness:2026-09-03");
    expect(requirement?.observation).toContain("2 unresolved guest countries");
    expect(requirement?.observation).not.toContain("unresolved nationalities");
    expect(requirement?.observation).toContain("3 coverage gaps · breakdown unavailable");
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
