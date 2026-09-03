import {describe,expect,it} from "vitest";
import {extractNationalityFromPayload} from "@/server/cloudbeds-nationalities";

describe("Cloudbeds guest profile nationality extraction",()=>{
  it("reads guestNationality from a nested getGuest response",()=>{
    expect(extractNationalityFromPayload({success:true,data:{guestID:"1",guestNationality:"DE"}})).toEqual({code:"DE",name:"Germany"});
  });

  it("handles a nested guest object",()=>{
    expect(extractNationalityFromPayload({data:{guest:{guestID:"2",nationalityCode:"MX"}}})).toEqual({code:"MX",name:"Mexico"});
  });

  it("does not infer nationality from residence country",()=>{
    expect(extractNationalityFromPayload({data:{guestID:"3",guestCountry:"US"}})).toBeNull();
  });
});
