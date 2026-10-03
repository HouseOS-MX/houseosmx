import type {ActivityRecurrenceSeries,CalendarEvent,ToolsState} from "@/domain/tools";

export const seriesNavigationId=(id:string)=>`series:${id}`;
export const eventCommandHref=(event:CalendarEvent)=>`/operations/events/${encodeURIComponent(event.id)}`;

export function eventBuilderNavigation(state:Pick<ToolsState,"calendarEvents"|"activityRecurrenceSeries"|"standards">){
  const series=(state.activityRecurrenceSeries||[]).map(row=>({
    series:row,
    standard:state.standards.find(standard=>standard.id===row.activityStandardId&&standard.version===row.activityStandardVersion),
    occurrences:state.calendarEvents.filter(event=>event.type==="ACTIVITY"&&event.recurrenceSeriesId===row.id).slice().sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)),
  }));
  const seriesIds=new Set(series.map(row=>row.series.id));
  // Preserve orphaned references as individual choices rather than hiding truth.
  const oneOffs=state.calendarEvents.filter(event=>!event.briefArchive&&["EVENT","ACTIVITY","SPECIAL_DATE"].includes(event.type)&&!(event.type==="ACTIVITY"&&event.recurrenceSeriesId&&seriesIds.has(event.recurrenceSeriesId)));
  return{series,oneOffs};
}

export type BuilderSeries=ReturnType<typeof eventBuilderNavigation>["series"][number];
export function recurrenceDescription(series:ActivityRecurrenceSeries){
  const day=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][series.weekday]||"Weekday unavailable";
  return `Weekly · ${day} · ${series.startDate}${series.endDate?` → ${series.endDate}`:" · ongoing"}`;
}
