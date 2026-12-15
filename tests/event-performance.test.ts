import {describe,expect,it} from "vitest";
import {eventPerformanceRows,eventPerformanceSummary} from "@/domain/event-performance";
import type {CalendarEvent,EventPlan} from "@/domain/tools";
const event=(id:string,title:string,expectedAttendance?:number):CalendarEvent=>({id,title,type:"EVENT",date:"2026-09-01",start:"20:00",end:"22:00",location:"Bar",owner:"Activities",status:"PUBLISHED",guestFacing:true,expectedAttendance});
const plan=(eventId:string,participants?:number,spotsSold?:number,eventRevenue?:number):EventPlan=>({id:`p-${eventId}`,eventId,status:"PUBLISHED",intention:"",guestPromise:"",dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:"",performance:{participants,spotsSold,eventRevenue}});
describe("event performance",()=>{
 it("uses recorded results only",()=>{const rows=eventPerformanceRows([event("a","Karaoke",40),event("b","Quiz",20),event("c","No result")],[plan("a",32,35,4200),plan("b",18,18,2700)]),summary=eventPerformanceSummary(rows);expect(summary.eventsTracked).toBe(3);expect(summary.eventsWithResults).toBe(2);expect(summary.spotsSold).toBe(53);expect(summary.averageParticipation).toBe(25);expect(summary.mostPopular?.title).toBe("Karaoke");expect(summary.totalEventRevenue).toBe(6900);expect(summary.coveragePct).toBeCloseTo(66.67,2)});
 it("does not invent participation when no result was recorded",()=>{const rows=eventPerformanceRows([event("a","Karaoke",40)],[]),summary=eventPerformanceSummary(rows);expect(rows[0].participants).toBeNull();expect(summary.averageParticipation).toBeNull();expect(summary.mostPopular).toBeNull()});
});
describe("saved event facts",()=>{
 const fact=(value:number)=>({value,verification:"VERIFIED_MANUAL" as const,source:"Door",actor:"Lead",recordedAt:"2026-09-01T22:00:00Z"});
 const bar={...fact(19972.5),verification:"VERIFIED_SOURCE" as const,source:"Event ledger"};
 it("matches the occurrence by id even on the same night and keeps bar sales separate from commission",()=>{
  const a=plan("a",80,12,900),b=plan("b");
  a.performance={...a.performance,commissionAmount:100,facts:{UNIQUE_EVENT_PARTICIPANTS:fact(42),GUESTS_IN_HOUSE:fact(84),EVENT_ATTRIBUTED_BAR_REVENUE:bar,FULL_NIGHT_BAR_REVENUE:fact(30867.5)}};
  b.performance={facts:{UNIQUE_EVENT_PARTICIPANTS:fact(0),EVENT_ATTRIBUTED_BAR_REVENUE:fact(0)}};
  const rows=eventPerformanceRows([event("a","Party"),{...event("b","Party"),type:"ACTIVITY"}],[b,a]);
  expect(rows[0]).toMatchObject({participants:42,participationRatePct:50,eventBarRevenue:19972.5,eventRevenue:900,netRevenue:800});
  expect(rows[1]).toMatchObject({participants:0,eventBarRevenue:0,recorded:true});
  expect(eventPerformanceSummary(rows)).toMatchObject({eventsWithParticipants:2,eventsWithBarRevenue:2,averageParticipation:21,totalEventRevenue:900,totalNetRevenue:800});
 });
 it("shows facts independently without substituting nightly sales, tickets, peak attendance or unverified entries",()=>{
  const a=plan("a"),b=plan("b"),c=plan("c");
  a.performance={facts:{UNIQUE_EVENT_PARTICIPANTS:fact(32),FULL_NIGHT_BAR_REVENUE:fact(23600)}};
  b.performance={facts:{EVENT_ATTRIBUTED_BAR_REVENUE:bar,PEAK_ATTENDANCE:fact(42)}};
  c.performance={participants:16,spotsSold:11,eventRevenue:220,facts:{UNIQUE_EVENT_PARTICIPANTS:{...fact(18),verification:"UNKNOWN"},EVENT_ATTRIBUTED_BAR_REVENUE:{...bar,source:""}}};
  const rows=eventPerformanceRows([event("a","Quiz"),event("b","Bar"),event("c","Test")],[a,b,c]);
  expect(rows.map(r=>[r.participants,r.eventBarRevenue])).toEqual([[32,null],[null,19972.5],[null,null]]);
  expect(eventPerformanceSummary(rows)).toMatchObject({eventsWithResults:3,averageParticipation:32,eventsWithParticipants:1,eventsWithBarRevenue:1,spotsSold:11});
 });
});
