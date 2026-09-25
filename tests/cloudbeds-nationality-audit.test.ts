import {describe,expect,it} from "vitest";
import {auditOnlyNationalityEvidence,nationalityCustomFieldMetadata} from "@/server/cloudbeds-nationality-audit";

describe("Cloudbeds nationality audit boundary",()=>{
 it("inspects Guest Information Template nationality without reclassifying ordinary canonical fields",()=>{
  const rows=auditOnlyNationalityEvidence({guestNationality:"MX",guestRequirements:{Nationality:"US",countryOfBirth:"CA",documentIssuingCountry:"GB"}},"guest:1");
  expect(rows).toEqual([{guestReference:"guest:1",sourceType:"GUEST_INFORMATION_TEMPLATE",fieldPath:"guestRequirements.Nationality",normalizedSafeValue:"US",present:true}]);
 });
 it("reports nationality-like custom metadata as audit-only with its scope",()=>{
  expect(nationalityCustomFieldMetadata({data:[{id:"cf-1",label:"Citizenship",scope:"guest"},{id:"cf-2",label:"Residence country",scope:"guest"}]})).toEqual([{fieldKey:"cf-1",label:"Citizenship",scope:"GUEST",semanticConfidence:"EXPLICIT_NATIONALITY",canonicalUse:false}]);
 });
 it("keeps reservation-scoped candidates visibly noncanonical",()=>{
  expect(nationalityCustomFieldMetadata([{id:"cf-r",label:"Guest nationality note",entityType:"reservation"}])[0]).toMatchObject({scope:"RESERVATION",canonicalUse:false});
 });
});
