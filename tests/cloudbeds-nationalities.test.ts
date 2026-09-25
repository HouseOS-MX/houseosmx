import {describe,expect,it} from "vitest";
import {extractCountryForGuest,extractCountryFromPayload,extractNationalityForGuest,extractNationalityFromPayload,resolveNationalityRow,resolveResidenceCountryRow} from "@/server/cloudbeds-nationalities";

describe("Cloudbeds guest country and nationality extraction",()=>{
  it("reads guestNationality from a nested getGuest response",()=>{
    expect(extractNationalityFromPayload({success:true,data:{guestID:"1",guestNationality:"DE"}})).toEqual({code:"DE",name:"Germany"});
  });

  it("handles a nested guest nationality object",()=>{
    expect(extractNationalityFromPayload({data:{guest:{guestID:"2",nationalityCode:"MX"}}})).toEqual({code:"MX",name:"Mexico"});
  });

  it("matches the correct additional guest inside a reservation response",()=>{
    const payload={data:{guestList:[{guestID:"10",guestNationality:"US"},{guestID:"11",guestNationality:"FR"}]}};
    expect(extractNationalityForGuest(payload,"11")).toEqual({code:"FR",name:"France"});
  });

  it("does not pretend residence country is nationality",()=>{
    expect(extractNationalityFromPayload({data:{guestID:"3",guestCountry:"US"}})).toBeNull();
  });

  it("reads Cloudbeds profile country only as residence country",()=>{
    expect(extractCountryFromPayload({data:{guestID:"3",guestCountry:"US"}})).toEqual({code:"US",name:"United States"});
  });

  it("uses only the approved nationality aliases and records provenance",()=>{
    const truth=resolveNationalityRow({guestNationality:"MX",guestCountry:"US",countryOfBirth:"CA",passportIssuingCountry:"GB"},"2026-09-25T12:00:00.000Z");
    expect(truth).toMatchObject({state:"KNOWN",normalizedValue:"MX",sourceField:"guestNationality",sourceType:"CLOUDBEDS_STANDARD_FIELD",freshness:"LIVE"});
    expect(truth.evidence.map(row=>row.field)).toEqual(["guestNationality"]);
  });

  it("reports conflicting legitimate nationality aliases instead of choosing one",()=>{
    expect(resolveNationalityRow({guestNationality:"MX",nationalityCode:"US"})).toMatchObject({state:"CONFLICT",value:null,sourceField:null});
  });

  it("keeps residence country independent from nationality",()=>{
    expect(resolveNationalityRow({guestCountry:"US"})).toMatchObject({state:"UNKNOWN",value:null});
    expect(resolveResidenceCountryRow({guestCountry:"US"})).toMatchObject({state:"KNOWN",normalizedValue:"US",sourceField:"guestCountry"});
  });

  it("matches profile country to the exact guest in a multi-guest reservation",()=>{
    const reservation={data:{guests:[{guestID:"11",country:"DE"},{guestID:"12",country:"FR"}]}};
    expect(extractCountryForGuest(reservation,"12")).toEqual({code:"FR",name:"France"});
  });
});
