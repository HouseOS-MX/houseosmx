import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {resolveNationalityRow,resolveResidenceCountryRow,type GuestNationalityTruth,type GuestTruthCounts} from "@/server/cloudbeds-nationalities";
import {auditOnlyNationalityEvidence,buildNationalityAuditFromCanonicalPopulation,buildNationalityEvidenceAuditView,nationalityCustomFieldMetadata,requireCurrentNationalityPopulation} from "@/server/cloudbeds-nationality-audit";
import type {GuestSignal,GuestNationalitySummary} from "@/server/cloudbeds-guest-intelligence";
import {permissionForProductionPath} from "@/config/access/production-route-permissions";
import {rolePermissions} from "@/config/access/permissions";

const counts=(known:number,unknown:number,conflict=0,incomplete=0):GuestTruthCounts=>({KNOWN:known,UNKNOWN:unknown,CONFLICT:conflict,INCOMPLETE:incomplete,total:known+unknown+conflict+incomplete});
const guest=(id:string,nationality:unknown={}):GuestNationalityTruth=>({guestReference:`guest:${id}`,reservationReference:`reservation:${id}`,nationality:resolveNationalityRow(nationality,"2026-09-25T12:00:00.000Z"),residenceCountry:resolveResidenceCountryRow({guestCountry:"MX"},"2026-09-25T12:00:00.000Z")});
const signal=(id:string|null,index=1):GuestSignal=>({reservationID:`reservation-${index}`,guestID:id,guestName:`Synthetic ${index}`,birthDate:null,checkIn:"2026-09-24",checkOut:"2026-09-27",status:"checked_in",birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null});
const summary:GuestNationalitySummary={countries:[],representedGuests:0,unknownGuests:0,totalGuests:0};

describe("Cloudbeds nationality audit boundary",()=>{
 it("inspects structured and map Guest Information Template nationality without consuming ordinary canonical fields",()=>{
  const rows=auditOnlyNationalityEvidence({guestNationality:"MX",guestRequirements:[{key:"citizenship",label:"Citizenship",type:"select",value:"US"}],other:{guestRequirements:{Nationality:"CA",countryOfBirth:"GB",documentIssuingCountry:"FR"}}},"guest:1");
  expect(rows.map(row=>({key:row.fieldKey,value:row.normalizedSafeValue,type:row.sourceType,safe:row.identitySafe}))).toEqual([{key:"citizenship",value:"US",type:"GUEST_INFORMATION_TEMPLATE",safe:true},{key:"Nationality",value:"CA",type:"GUEST_INFORMATION_TEMPLATE",safe:true}]);
  expect(rows.some(row=>row.normalizedSafeValue==="MX")).toBe(false);
 });
 it("reports sanitized guest and reservation custom metadata",()=>{
  expect(nationalityCustomFieldMetadata({data:[{id:"cf-1",label:"Citizenship",shortcode:"citizen",scope:"guest",type:"select",active:true},{id:"cf-r",label:"Guest nationality note",entityType:"reservation"},{id:"cf-2",label:"Residence country",scope:"guest"}]})).toEqual([
   {fieldKey:"cf-1",label:"Citizenship",shortcode:"citizen",scope:"GUEST",fieldType:"select",active:true,semanticConfidence:"EXPLICIT_NATIONALITY",canonicalUse:false},
   {fieldKey:"cf-r",label:"Guest nationality note",shortcode:null,scope:"RESERVATION",fieldType:null,active:null,semanticConfidence:"EXPLICIT_NATIONALITY",canonicalUse:false},
  ]);
 });
 it("reconciles aggregate counts, recovery, conflict and unsafe reservation scope without guest identifiers",()=>{
  const guests=[guest("one"),guest("two"),guest("three",{guestNationality:"US"})];
  const template=(id:string,value:string)=>auditOnlyNationalityEvidence({guestRequirements:[{key:"citizenship",label:"Citizenship",value}]},`guest:${id}`);
  const custom=(id:string,value:string)=>auditOnlyNationalityEvidence({customFields:[{id:"cf-nationality",label:"Nationality",scope:"guest",value}]},`guest:${id}`);
  const view=buildNationalityEvidenceAuditView({guests,nationalityTruth:counts(1,2),residenceCountryTruth:counts(3,0)},[
   {guestReference:"guest:one",status:"READ",evidence:[...template("one","MX"),...custom("one","MX")]},
   {guestReference:"guest:two",status:"READ",evidence:template("two","CA")},
   {guestReference:"guest:three",status:"READ",evidence:template("three","GB")},
  ],[
   {fieldKey:"cf-nationality",label:"Nationality",shortcode:null,scope:"GUEST",fieldType:"text",active:true,semanticConfidence:"EXPLICIT_NATIONALITY",canonicalUse:false},
   {fieldKey:"cf-reservation",label:"Citizenship",shortcode:null,scope:"RESERVATION",fieldType:"text",active:true,semanticConfidence:"EXPLICIT_NATIONALITY",canonicalUse:false},
  ],"READ","2026-09-25T12:00:00.000Z");
  expect(view.population).toMatchObject({eligibleGuests:3,resolvedIdentities:3,unresolvedIdentities:0,standardNationality:{populated:1,blank:2}});
  expect(view.guestInformationTemplate).toMatchObject({identitySafePopulated:3,blank:0,unsafeAssociation:0});
  expect(view.guestCustomNationality.identitySafePopulated).toBe(1);
  expect(view.agreement).toEqual({standardAndTemplateAgree:0,alternateSourcesAgree:1,conflicts:1});
  expect(view.recoveryPotential).toMatchObject({unknownRecoverableFromTemplate:2,unknownRecoverableFromGuestCustomField:1,overlap:1,stillNoNationalityEvidence:0});
  expect(view.reservationCustomNationality.fields[0]).toMatchObject({scope:"RESERVATION",classification:"REJECTED",deterministicGuestAssociation:false});
  expect(JSON.stringify(view)).not.toMatch(/guest:(one|two|three)|Mario|passportNumber|@example\.com/);
  expect(view.guarantees).toMatchObject({rawProviderPayloadExposed:false,guestIdentifiersExposed:false,providerWrites:false,houseOsWrites:false});
 });
 it("keeps the page and API Owner-only and read-only",()=>{
  expect(permissionForProductionPath("/operations/integrations/nationality-evidence")).toBe("NATIONALITY_EVIDENCE_AUDIT_VIEW");
  expect(rolePermissions.Owner).toContain("NATIONALITY_EVIDENCE_AUDIT_VIEW");
  expect(rolePermissions["General Manager"]).not.toContain("NATIONALITY_EVIDENCE_AUDIT_VIEW");
  expect(rolePermissions.Reception).not.toContain("NATIONALITY_EVIDENCE_AUDIT_VIEW");
  const route=readFileSync("src/app/api/integrations/cloudbeds/nationality-audit/route.ts","utf8"),page=readFileSync("src/app/operations/integrations/nationality-evidence/page.tsx","utf8");
  expect(route).toContain('user.role!=="Owner"');expect(route).toContain("status:401");expect(route).not.toMatch(/POST|PUT|PATCH|DELETE/);
  expect(page).not.toMatch(/guestName|dateOfBirth|passport|phone|email|rawProvider|process\.env/);
 });
 it("does not change the Phase 1 nationality resolver semantics",()=>{
  expect(resolveNationalityRow({guestCountry:"MX",profileCountry:"US"}).state).toBe("UNKNOWN");
  expect(resolveNationalityRow({guestNationality:"MX",nationality:"US"}).state).toBe("CONFLICT");
  expect(resolveNationalityRow({guestNationality:"MX",guestNationalityCode:"MX"})).toMatchObject({state:"KNOWN",normalizedValue:"MX"});
 });
 it("fails closed instead of presenting provider unavailability as a real zero population",()=>{
  expect(()=>requireCurrentNationalityPopulation({guests:[],nationalities:summary,residenceCountries:summary,nationalityTruth:counts(0,0),residenceCountryTruth:counts(0,0),diagnostics:{source:"canonical-fallback",candidates:0,directNationalities:0,profileLookups:0,reservationLookups:0,emptyProfiles:0,lookupFailures:0,countryFallbacks:0}})).toThrow(/INCOMPLETE/);
 });
 it("uses the canonical current-guest population, fetches each resolved ID once and preserves unresolved positions",async()=>{
  const calls:string[]=[];
  const view=await buildNationalityAuditFromCanonicalPopulation({date:"2026-09-25",expectedGuests:3,guests:[signal("one",1),signal("one",1),signal("two",2),signal(null,3)],freshness:"LIVE",asOf:"2026-09-25T12:00:00.000Z"},{
   getGuest:async id=>{calls.push(id);return{data:{guestID:id,guestNationality:id==="one"?"MX":null,guestRequirements:[{key:"citizenship",label:"Citizenship",value:id==="two"?"CA":"MX"}]}}},
   getCustomFields:async()=>({data:[]}),
  });
  expect(calls.sort()).toEqual(["one","two"]);
  expect(view.population).toMatchObject({eligibleGuests:3,resolvedIdentities:2,unresolvedIdentities:1,source:"CANONICAL_CURRENT_GUESTS",freshness:"LIVE",complete:true});
  expect(view.population.nationality).toMatchObject({KNOWN:1,UNKNOWN:1,INCOMPLETE:1,total:3});
  expect(view.guestInformationTemplate).toMatchObject({profilesRead:2,profilesUnavailable:1,identitySafePopulated:2});
  expect(JSON.stringify(view)).not.toMatch(/guest:(one|two)|Synthetic|reservation-/);
 });
 it("limits provider fanout to four and represents failed detail as INCOMPLETE rather than UNKNOWN",async()=>{
  let active=0,maxActive=0;
  const guests=Array.from({length:8},(_,index)=>signal(`g${index+1}`,index+1));
  const view=await buildNationalityAuditFromCanonicalPopulation({date:"2026-09-25",expectedGuests:8,guests,freshness:"LIVE",asOf:"2026-09-25T12:00:00.000Z"},{
   getGuest:async id=>{active++;maxActive=Math.max(maxActive,active);await new Promise(resolve=>setTimeout(resolve,2));active--;if(id==="g8")throw new Error("detail unavailable");return{data:{guestID:id}}},
   getCustomFields:async()=>({data:[]}),
  });
  expect(maxActive).toBeLessThanOrEqual(4);
  expect(view.population.nationality).toMatchObject({KNOWN:0,UNKNOWN:7,INCOMPLETE:1,total:8});
  expect(view.recoveryPotential.providerDetailIncomplete).toBe(1);
  expect(view.recoveryPotential.stillNoNationalityEvidence).toBe(7);
 });
 it("keeps an unavailable canonical population unavailable instead of substituting zero",async()=>{
  await expect(buildNationalityAuditFromCanonicalPopulation({date:"2026-09-25",expectedGuests:3,guests:[],freshness:"STALE",asOf:"2026-09-25T12:00:00.000Z"},{getGuest:async()=>({}),getCustomFields:async()=>({})})).rejects.toThrow(/INCOMPLETE/);
 });
});
