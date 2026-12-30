import {describe,expect,it} from "vitest";
import {calendarTimelineStatus} from "@/domain/calendar-lifecycle";
import type {CalendarEvent} from "@/domain/tools";

const event=(overrides:Partial<CalendarEvent>={}):CalendarEvent=>({
  id:"EVT-1",
  title:"Karaoke",
  type:"EVENT",
  date:"2026-09-02",
  start:"20:00",
  end:"22:00",
  location:"4F rooftop",
  owner:"Activities",
  status:"PUBLISHED",
  guestFacing:true,
  ...overrides,
});

describe("House Calendar timeline lifecycle",()=>{
  it("keeps a confirmed event published before its start time",()=>{
    expect(calendarTimelineStatus(event(),new Date("2026-09-03T01:00:00Z"))).toBe("PUBLISHED");
  });

  it("derives ACTIVE during the published event window",()=>{
    expect(calendarTimelineStatus(event(),new Date("2026-09-03T02:30:00Z"))).toBe("ACTIVE");
  });

  it("derives COMPLETED after the published event end time",()=>{
    expect(calendarTimelineStatus(event(),new Date("2026-09-03T04:00:00Z"))).toBe("COMPLETED");
  });

  it("keeps draft work outside the official operating timeline",()=>{
    expect(calendarTimelineStatus(event({status:"DRAFT"}),new Date("2026-09-03T02:30:00Z"))).toBe("DRAFT");
  });

  it("presents archived calendar objects as CANCELLED",()=>{
    expect(calendarTimelineStatus(event({status:"ARCHIVED"}),new Date("2026-09-03T02:30:00Z"))).toBe("CANCELLED");
  });

  it("treats the middle of a published multi-day event as ACTIVE",()=>{
    expect(calendarTimelineStatus(event({date:"2026-09-01",endDate:"2026-09-03"}),new Date("2026-09-02T18:00:00Z"))).toBe("ACTIVE");
  });
});

it('matches Event Command for a legacy overnight date with no explicit end date',()=>{
 const night=event({end:'03:00'});
 expect(calendarTimelineStatus(night,new Date('2026-09-03T03:30:00Z'))).toBe('ACTIVE');
 expect(calendarTimelineStatus(night,new Date('2026-09-03T07:30:00Z'))).toBe('ACTIVE');
 expect(calendarTimelineStatus(night,new Date('2026-09-03T09:00:00Z'))).toBe('COMPLETED');
});
