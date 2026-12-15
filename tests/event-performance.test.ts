import {describe,expect,it} from "vitest";
import {eventPerformanceRows,eventPerformanceSummary} from "@/domain/event-performance";
import type {CalendarEvent,EventPlan} from "@/domain/tools";
const event=(id:string,title:string,expectedAttendance?:number):CalendarEvent=>({id,title,type:"EVENT",date:"2026-09-01",start:"20:00",end:"22:00",location:"Bar",owner:"Activities",status:"PUBLISHED",guestFacing:true,expectedAttendance});
const plan=(eventId:string,participants?:number,spotsSold?:number,eventRevenue?:number):EventPlan=>({id:`p-${eventId}`,eventId,status:"PUBLISHED",intention:"",guestPromise:"",dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:"",performance:{participants,spotsSold,eventRevenue}});
describe("event performance",()=>{
 it("uses recorded results only",()=>{const rows=eventPerformanceRows([event("a","Karaoke",40),event("b","Quiz",20),event("c","No result")],[plan("a",32,35,4200),plan("b",18,18,2700)]),summary=eventPerformanceSummary(rows);expect(summary.eventsTracked).toBe(3);expect(summary.eventsWithResults).toBe(2);expect(summary.spotsSold).toBe(53);expect(summary.averageParticipation).toBe(25);expect(summary.mostPopular?.title).toBe("Karaoke");expect(summary.totalEventRevenue).toBe(6900);expect(summary.coveragePct).toBeCloseTo(66.67,2)});
 it("does not invent participation when no result was recorded",()=>{const rows=eventPerformanceRows([event("a","Karaoke",40)],[]),summary=eventPerformanceSummary(rows);expect(rows[0].participants).toBeNull();expect(summary.averageParticipation).toBeNull();expect(summary.mostPopular).toBeNull()});
});
