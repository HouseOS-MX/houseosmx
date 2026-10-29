import {describe,expect,it} from "vitest";
import {reconcileDobGuests,DOB_REFRESH_MS} from "@/server/cloudbeds-dob-snapshot";
import {dobGuestKey,type DobEvidence} from "@/server/cloudbeds-dob";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";

const date="2026-09-20",horizonEnd="2026-09-26";
const guest=(id:string,birthDate:string|null="1990-09-20",overrides:Partial<GuestSignal>={}):GuestSignal=>({reservationID:`r-${id}`,guestID:id,guestName:id==="mark"?"Mark Brandon Mediate":`Guest ${id}`,birthDate,checkIn:"2026-09-18",checkOut:"2026-09-22",status:"checked_in",birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null,...overrides});
const evidence=(guests:GuestSignal[],value:DobEvidence)=>Object.fromEntries(guests.map(row=>[dobGuestKey(row),value]));
const merge=(prior:GuestSignal[],current:GuestSignal[],values:Record<string,DobEvidence>,populationComplete=true,day=date,end=horizonEnd)=>reconcileDobGuests({prior,current,evidence:values,populationComplete,date:day,horizonEnd:end,mode:"BIRTHDAY"});
const mergeRoster=(prior:GuestSignal[],current:GuestSignal[],values:Record<string,DobEvidence>,populationComplete=false)=>reconcileDobGuests({prior,current,evidence:values,populationComplete,date,horizonEnd,mode:"ROSTER"});

describe("Cloudbeds DOB and birthday continuity",()=>{
 it("establishes a birthday from a complete authoritative refresh",()=>{
  const mark=guest("mark"),result=merge([], [mark], evidence([mark],"DOB_PRESENT"));
  expect(result).toMatchObject([{guestName:"Mark Brandon Mediate",birthDate:"1990-09-20",birthdayDate:"2026-09-20",birthdayToday:true}]);
 });

 it("retains a confirmed birthday when a partial refresh omits that guest",()=>{
  const mark=merge([], [guest("mark")], evidence([guest("mark")],"DOB_PRESENT"));
  expect(merge(mark,[],{},false)).toMatchObject([{guestName:"Mark Brandon Mediate",birthdayDate:"2026-09-20"}]);
 });

 it("reproduces 42 to 70 to 33 coverage without losing a confirmed birthday",()=>{
  const population=Array.from({length:110},(_,index)=>guest(index===0?"mark":String(index),index<70?`1990-09-${String(20+index%7).padStart(2,"0")}`:null));
  const pass=(count:number)=>population.map((row,index)=>({...row,birthDate:index<count?row.birthDate:null}));
  let state=merge([],pass(42),evidence(pass(42),"UNCONFIRMED"),false);
  state=merge(state,pass(70),Object.fromEntries(pass(70).map((row,index)=>[dobGuestKey(row),index<70?"DOB_PRESENT":"UNCONFIRMED"])),false);
  state=merge(state,pass(33),Object.fromEntries(pass(33).map((row,index)=>[dobGuestKey(row),index<33?"DOB_PRESENT":"UNCONFIRMED"])),false);
  expect(state.filter(row=>row.birthDate)).toHaveLength(70);
  expect(state.find(row=>row.guestID==="mark")?.birthdayDate).toBe("2026-09-20");
 });

 it("applies an authoritative DOB correction",()=>{
  const prior=merge([], [guest("mark")], evidence([guest("mark")],"DOB_PRESENT"));
  const corrected=guest("mark","1990-09-21"),result=merge(prior,[corrected],evidence([corrected],"DOB_PRESENT"));
  expect(result[0]).toMatchObject({birthDate:"1990-09-21",birthdayDate:"2026-09-21",birthdayToday:false});
 });

 it("clears a guest absent from a complete authoritative population",()=>{
  const prior=merge([], [guest("mark")], evidence([guest("mark")],"DOB_PRESENT"));
  expect(merge(prior,[],{},true)).toEqual([]);
 });

 it("clears an alert after its applicable date passes",()=>{
  const prior=merge([], [guest("mark")], evidence([guest("mark")],"DOB_PRESENT"));
  expect(merge(prior,[],{},false,"2026-09-21","2026-09-27")).toEqual([]);
 });

 it("preserves a confirmed DOB when the current lookup is unconfirmed",()=>{
  const prior=merge([], [guest("mark")], evidence([guest("mark")],"DOB_PRESENT"));
  const missing=guest("mark",null),result=merge(prior,[missing],evidence([missing],"UNCONFIRMED"),false);
  expect(result[0].birthDate).toBe("1990-09-20");
 });

 it("clears a confirmed DOB only after an authoritative null observation",()=>{
  const prior=merge([], [guest("mark")], evidence([guest("mark")],"DOB_PRESENT"));
  const missing=guest("mark",null),result=merge(prior,[missing],evidence([missing],"DOB_ABSENT_CONFIRMED"));
  expect(result[0]).toMatchObject({birthDate:null,birthdayDate:null});
 });

 it("matches the same guest across an extension reservation",()=>{
  const prior=merge([], [guest("mark")], evidence([guest("mark")],"DOB_PRESENT"));
  const extension=guest("mark",null,{reservationID:"r-extension",checkOut:"2026-09-24"}),result=merge(prior,[extension],evidence([extension],"UNCONFIRMED"),false);
  expect(result).toHaveLength(1);expect(result[0]).toMatchObject({reservationID:"r-extension",birthDate:"1990-09-20",birthdayDate:"2026-09-20"});
 });

 it("preserves confirmed DOB across an unambiguous extension handoff with a new guest ID",()=>{
  const prior=guest("old-id","1990-09-20",{guestName:"Extension Guest",checkIn:"2026-09-18",checkOut:date});
  const extension=guest("new-id",null,{guestName:"Extension Guest",checkIn:date,checkOut:"2026-09-24"});
  const result=mergeRoster([prior],[extension],evidence([extension],"UNCONFIRMED"));
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({guestID:"new-id",reservationID:"r-new-id",birthDate:"1990-09-20"});
 });

 it("uses a ten-minute source cadence while leaving operational polling at sixty seconds",()=>{
  expect(DOB_REFRESH_MS).toBe(600000);
  const source=readFileSync(resolve(process.cwd(),"src/app/operations/overview/page.tsx"),"utf8");
  expect(source).toContain("next=nextBirthdayRefreshDelay(body)");expect(source).toContain("setTimeout(()=>void load(),next)");
  expect(readFileSync(resolve(process.cwd(),"src/components/OverviewOperationalSurface.tsx"),"utf8")).toContain("refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS");
 });
});
