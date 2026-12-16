import type {CalendarEvent, ToolsState} from './tools';
import type {RecurrenceClock} from './activity-recurrence';

export function titleTargets(state:ToolsState, selected:CalendarEvent, clock:RecurrenceClock){
  function upcoming(event:CalendarEvent){
    return !event.briefArchive && !event.recurrenceArchived && !event.recurrenceOverride &&
      (event.date>clock.date || (event.date===clock.date && /^([01]\d|2[0-3]):[0-5]\d$/.test(event.start) && event.start>clock.time));
  }
  function hasResults(event:CalendarEvent){
    return state.eventPlans.some(plan=>{
      if(plan.eventId!==event.id)return false;
      const p=plan.performance;
      return plan.status==='ARCHIVED'||(event.type==='EVENT'&&plan.status!=='DRAFT')||plan.closeoutCompletedAt||
        plan.debrief||p?.recordedAt||p?.participants!=null||p?.spotsSold!=null||p?.eventRevenue!=null||
        p?.commissionAmount!=null||p?.guestsInHouse!=null||p?.notes||Object.keys(p?.facts??{}).length>0;
    });
  }
  if(!upcoming(selected))return null;
  if(selected.type==='EVENT' && selected.status==='DRAFT' && !selected.recurrenceSeriesId && !hasResults(selected))
    return {scope:'DRAFT' as const,events:[selected],series:undefined};
  if(selected.type!=='ACTIVITY'||!selected.recurrenceSeriesId||selected.status!=='PUBLISHED')return null;
  const matches=state.activityRecurrenceSeries?.filter(row=>row.id===selected.recurrenceSeriesId);
  if(matches?.length!==1||!matches[0].active)return null;
  const series=matches[0];
  const events=state.calendarEvents.filter(row=>row.type==='ACTIVITY' && row.recurrenceSeriesId===series.id &&
    row.status==='PUBLISHED' && upcoming(row) && !series.skippedDates.includes(row.recurrenceDate||row.date) &&
    !hasResults(row));
  if(!events.includes(selected))return null;
  return {scope:'SERIES' as const,events,series};
}

export function prepareCalendarTitle(state:ToolsState,id:string,clock:RecurrenceClock,
  input:{scope:'DRAFT'|'SERIES';seriesId?:string;expectedTitle:string;title:string;count:number}){
  const selected=state.calendarEvents.find(row=>row.id===id);
  if(!selected||selected.title!==input.expectedTitle||input.title===selected.title)return null;
  const group=titleTargets(state,selected,clock);
  if(!group||group.scope!==input.scope||group.series?.id!==input.seriesId||group.events.length!==input.count)return null;
  const ids=new Set(group.events.map(row=>row.id));
  if(ids.size!==group.events.length||state.calendarEvents.filter(row=>ids.has(row.id)).length!==ids.size)return null;
  // A legacy assignment may resolve by title alone. Never detach it or attach it to a new date.
  if(group.series && state.scheduleAssignments.some(a=>a.function==='Activities'&&!a.activityId&&
    group.events.some(e=>a.date===e.date&&(a.position===e.title||a.position===input.title))))return null;
  const next={...state,calendarEvents:state.calendarEvents.map(row=>ids.has(row.id)?{...row,title:input.title}:row)};
  if(group.series)next.activityRecurrenceSeries=state.activityRecurrenceSeries!.map(row=>
    row===group.series?{...row,title:input.title,titleCorrected:true}:row);
  return {next,group};
}
