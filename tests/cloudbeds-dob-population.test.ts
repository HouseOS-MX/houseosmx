import {describe,expect,it} from "vitest";
import {isCurrentDobGuest,reconcileCurrentDobProfiles} from "@/server/cloudbeds-dob-population";
import {calculateGuestDataCoverage} from "@/server/guest-data-completeness-control";
import {reconcileDobGuests,type CloudbedsDobSnapshot} from "@/server/cloudbeds-dob-snapshot";
import {evaluateDobThreeS,buildDobCaptureRequirement} from "@/server/dob-three-s";
import {dobGuestKey,type DobEvidence} from "@/server/cloudbeds-dob";
import {birthdayDateWithinStay,type GuestSignal} from "@/server/cloudbeds-guest-intelligence";

import {projectCurrentDobCoverage} from "@/server/cloudbeds-dob-coverage";
import {dobToday} from "./fixtures/dob-population";

const date="2026-10-01",horizonEnd="2026-10-07";
const guest=(overrides:Partial<GuestSignal>={}):GuestSignal=>({guestID:"g-1",reservationID:"r-1",guestName:"Synthetic Guest",birthDate:"1990-10-01",checkIn:"2026-09-28",checkOut:date,status:"checked_in",birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null,...overrides});
const coverage=(guests:GuestSignal[],expectedGuests=guests.length,serviceDate=date)=>calculateGuestDataCoverage({guests,expectedGuests,serviceDate,dobSourceAvailable:true,nationalities:{countries:[],representedGuests:expectedGuests,unknownGuests:0,totalGuests:expectedGuests}});
const merge=(prior:GuestSignal[],current:GuestSignal[],evidence:Record<string,DobEvidence>={},populationComplete=false,day=date)=>reconcileDobGuests({prior,current,evidence,populationComplete,date:day,horizonEnd,mode:"ROSTER"});

describe("DOB authoritative current population",()=>{
 it("includes checkout today while still checked in",()=>{
  expect(coverage([guest()])).toMatchObject({profileRecords:1,dobKnown:1,populationComplete:true});
 });
 it("excludes actual checkout even with a future scheduled checkout",()=>{
  expect(coverage([guest({status:"checked_out",checkOut:horizonEnd})],0)).toMatchObject({profileRecords:0,dobKnown:0,populationComplete:true});
 });
 it("includes checked-in guests with a future scheduled checkout",()=>{
  expect(coverage([guest({checkOut:horizonEnd})])).toMatchObject({profileRecords:1,dobKnown:1,populationComplete:true});
 });
 it("does not infer checkout from a past scheduled date",()=>{
  expect(coverage([guest({checkOut:"2026-09-30"})])).toMatchObject({profileRecords:1,dobKnown:1});
 });
 it.each(["checked_in","checked-in","checked in","in_house","in-house","inhouse"])("accepts authoritative status alias %s",status=>{
  expect(isCurrentDobGuest({status})).toBe(true);
 });
 it.each([false,true])("deduplicates extensions independently of row order (%s)",reverse=>{
  const old=guest({birthDate:"1990-10-01",checkOut:date}),extension=guest({reservationID:"r-extension",birthDate:null,checkIn:date,checkOut:horizonEnd});
  const rows=reverse?[extension,old]:[old,extension];
  expect(reconcileCurrentDobProfiles(rows)).toMatchObject([{reservationID:"r-extension",birthDate:"1990-10-01"}]);
  expect(coverage(rows,1)).toMatchObject({profileRecords:1,dobKnown:1,populationComplete:true});
  expect(merge([],rows,{"g:g-1":"UNCONFIRMED"},true)).toHaveLength(1);
 });
 it("keeps same-name companions with different guest IDs distinct",()=>{
  expect(reconcileCurrentDobProfiles([guest(),guest({guestID:"g-2"})])).toHaveLength(2);
 });
 it("deduplicates reservation/name identities when the guest ID is unavailable",()=>{
  expect(reconcileCurrentDobProfiles([guest({guestID:null}),guest({guestID:null,birthDate:null})])).toMatchObject([{birthDate:"1990-10-01"}]);
 });
 it("reports unresolved profile positions as partial without creating absent guest subjects",()=>{
  const rows=[guest(),guest({guestID:"g-2",birthDate:null})],diagnostics={candidates:1,profileLookups:1,profileSuccesses:0,datesFound:0,lookupFailures:1,sourceObserved:true,unresolved:1,complete:false};
  const snapshot:CloudbedsDobSnapshot={schemaVersion:1,date,horizonEnd,lastAttemptAt:"2026-10-01T12:00:00Z",status:"PARTIAL",message:"Synthetic partial source",roster:{guests:rows,quality:{status:"PARTIAL",expectedPopulation:3,observedPopulation:2,confirmedDobs:1,unresolved:1,populationComplete:false},diagnostics,confirmedAt:null},birthdays:{guests:[],upcomingBirthdays:[],quality:{status:"PARTIAL",expectedPopulation:null,observedPopulation:0,confirmedDobs:0,unresolved:0,populationComplete:false},diagnostics,confirmedAt:null}};
  expect(coverage(rows,3)).toMatchObject({profileRecords:2,profileMissing:1,populationComplete:false,dobKnown:1,birthdayAlertsComplete:false});
  const result=evaluateDobThreeS(snapshot,undefined,projectCurrentDobCoverage(dobToday(rows,1,snapshot.lastAttemptAt,date),snapshot));
  expect(result).toMatchObject({eligibleGuests:3,present:1,missing:0,unknown:2,auditResult:"INCOMPLETE",sourceComplete:false});
  expect(result.subjects).toHaveLength(2);
  expect(buildDobCaptureRequirement(result).status).toBe("WAITING_DEPENDENCY");
  expect(JSON.stringify(result)).not.toContain("1990-10-01");
 });
 it("retains checkout-today confirmed DOB evidence when a partial refresh omits or weakens it",()=>{
  const prior=guest();
  expect(merge([prior],[])).toEqual([prior]);
  expect(merge([prior],[guest({birthDate:null})],{"g:g-1":"UNCONFIRMED"})).toMatchObject([{birthDate:prior.birthDate}]);
 });
 it("honors confirmed DOB absence instead of retaining a contradicted fact",()=>{
  expect(merge([guest()],[guest({birthDate:null})],{"g:g-1":"DOB_ABSENT_CONFIRMED"})).toMatchObject([{birthDate:null}]);
 });
 it("removes an explicitly checked-out identity even during a partial refresh",()=>{
  expect(merge([guest()],[guest({status:"checked_out"})])).toEqual([]);
 });
 it("keeps the same population across midnight until authoritative state changes",()=>{
  const rows=[guest(),guest({guestID:"g-2",checkOut:horizonEnd})];
  expect(coverage(rows,2,"2026-09-30")).toEqual(coverage(rows,2,date));
  expect(merge(rows,[],{},false,"2026-09-30")).toHaveLength(2);
  expect(merge(rows,[],{},false,date)).toHaveLength(2);
  expect(coverage([rows[0],{...rows[1],status:"checked_out"}],1)).toMatchObject({profileRecords:1,dobKnown:1});
 });
 it("does not create a birthday beyond the existing stay or horizon policy",()=>{
  const row=guest({birthDate:"1990-10-02"});
  expect(coverage([row]).dobKnown).toBe(1);
  expect(birthdayDateWithinStay(row.birthDate,row.checkIn,row.checkOut,date,horizonEnd)).toBeNull();
  const birthday=reconcileDobGuests({prior:[],current:[row],evidence:{[dobGuestKey(row)]:"DOB_PRESENT"},populationComplete:true,date,horizonEnd,mode:"BIRTHDAY"});
  expect(birthday[0].birthdayDate).toBeNull();
 });
});
