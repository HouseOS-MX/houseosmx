import {describe,expect,it} from "vitest";
import {eventBuilderNavigation,eventCommandHref,recurrenceDescription,seriesNavigationId} from "@/domain/event-builder-navigation";
import {generateRecurringActivities,saveRecurringSeries} from "@/domain/activity-recurrence";
import type {CalendarEvent} from "@/domain/tools";
import {boundaryClock,recurrenceSeries,recurrenceState} from "./fixtures/recurring-activity";

const generated=()=>saveRecurringSeries(recurrenceState(),recurrenceSeries(),boundaryClock()).state;
const event=(id:string,type:CalendarEvent["type"]):CalendarEvent=>({id,type,title:id,date:"2026-09-25",start:"20:00",end:"23:00",location:"Bar",owner:"Activities",status:"PUBLISHED",guestFacing:true});
describe("Event Builder canonical navigation projection",()=>{
  it("compresses many dates into one series choice without modifying canonical data",()=>{
    const state=generated(),before=JSON.stringify(state),nav=eventBuilderNavigation(state);
    expect(nav.series).toHaveLength(1);expect(nav.oneOffs).toHaveLength(0);
    expect(nav.series[0].occurrences).toHaveLength(12);
    expect(nav.series[0].occurrences.map(row=>row.date)).toEqual(["2026-10-03","2026-10-10","2026-10-17","2026-10-24","2026-10-31","2026-11-07","2026-11-14","2026-11-21","2026-11-28","2026-12-05","2026-12-12","2026-12-19"]);
    expect(JSON.stringify(state)).toBe(before);expect(seriesNavigationId(nav.series[0].series.id)).toBe("series:REC-weekly-music");
  });
  it("preserves one-off Activities, Events, historical Events and orphaned references",()=>{
    const state=generated();state.calendarEvents.push(event("one-off","ACTIVITY"),event("friday-party","EVENT"),{...event("orphan","ACTIVITY"),recurrenceSeriesId:"missing"},event("holiday","SPECIAL_DATE"),{...event("archived","EVENT"),briefArchive:{reason:"CANCELLED",archivedAt:"2026-10-02",archivedBy:"owner",archivedByName:"Owner"}});
    expect(eventBuilderNavigation(state).oneOffs.map(row=>row.id)).toEqual(["one-off","friday-party","orphan","holiday"]);
    expect(state.calendarEvents.find(row=>row.id==="archived")?.briefArchive).toBeDefined();
  });
  it("groups by canonical series identity rather than title or Activity key",()=>{
    const state=generated(),second={...recurrenceSeries(),id:"other-series",active:false};
    state.activityRecurrenceSeries!.push(second);
    const nav=eventBuilderNavigation(state);expect(nav.series).toHaveLength(2);expect(nav.series[1].occurrences).toHaveLength(0);expect(nav.series[0].occurrences).toHaveLength(12);
  });
  it("uses the exact series pin while keeping each occurrence's independent pin and Command route",()=>{
    const state=generated();state.standards.push({...state.standards[0],id:"latest",version:4});
    const first=state.calendarEvents[0];first.activityStandardVersion=2;
    const nav=eventBuilderNavigation(state);expect(nav.series[0].standard?.version).toBe(3);expect(nav.series[0].occurrences[0].activityStandardVersion).toBe(2);
    for(const row of nav.series[0].occurrences)expect(eventCommandHref(row)).toBe("/operations/events/"+row.id);
    expect(new Set(nav.series[0].occurrences.map(row=>row.id)).size).toBe(12);
  });
  it("retains results/debrief isolation, archived dates and edited historical occurrences",()=>{
    const state=generated(),first=state.eventPlans[0],second=state.eventPlans[1];
    first.performance={...first.performance,participants:7};second.performance={...second.performance,participants:23};
    first.debrief={worked:"First date",improve:"Sound",surprised:"Rain",nextChange:"Cover",improvementOwner:"Owner",standardRevision:""};second.debrief={...first.debrief,worked:"Second date"};
    state.calendarEvents[0].briefArchive={reason:"OTHER",otherReason:"History",archivedAt:"2026-10-02",archivedBy:"Owner",archivedByName:"Owner"};
    state.calendarEvents[0].recurrenceOverride=true;
    const before=JSON.stringify(state),nav=eventBuilderNavigation(state);
    expect(nav.series[0].occurrences).toHaveLength(12);expect(nav.series[0].occurrences[0].briefArchive).toBeDefined();
    expect(state.eventPlans[0].performance?.participants).toBe(7);expect(state.eventPlans[1].performance?.participants).toBe(23);expect(state.eventPlans[0].debrief).not.toEqual(state.eventPlans[1].debrief);expect(JSON.stringify(state)).toBe(before);
  });
  it("reconstructs the same navigation after persisted reload and recurrence refresh",()=>{
    const state=generated(),reloaded=JSON.parse(JSON.stringify(state)),refreshed=generateRecurringActivities(reloaded,recurrenceSeries().id,boundaryClock()).state;
    expect(eventBuilderNavigation(refreshed)).toEqual(eventBuilderNavigation(state));
  });
  it("keeps an empty/paused series discoverable and explains exact recurrence settings",()=>{
    const state=recurrenceState(),series={...recurrenceSeries(),active:false,skippedDates:["2026-10-10"]};
    state.activityRecurrenceSeries=[series];expect(eventBuilderNavigation(state).series[0].occurrences).toHaveLength(0);
    expect(recurrenceDescription(series)).toBe("Weekly · Saturday · 2026-10-03 · ongoing");
    expect(recurrenceDescription({...series,endDate:"2026-12-01"})).toContain("→ 2026-12-01");
  });
});
