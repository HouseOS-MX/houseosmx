"use client";
import type {ActivityRecurrenceSeries, CalendarEvent} from "@/domain/tools";
import {goToPlanningSection} from "./PlanningLinks";

export const seriesRowId=(id:string)=>"calendar-series-"+id;

type Props={
  event:Pick<CalendarEvent,"type"|"status"|"recurrenceSeriesId">;
  series?:readonly Pick<ActivityRecurrenceSeries,"id"|"title"|"active"|"endDate">[];
  today:string;
};

export function ArchivedActivityNotice({event,series,today}:Props){
  if(event.type!=="ACTIVITY"||event.status!=="ARCHIVED")return null;
  const id=event.recurrenceSeriesId;
  const matches=id?series?.filter(row=>row.id===id):undefined;
  const row=matches?.length===1?matches[0]:undefined;
  const reason=!id?"This was a one-time activity.":
    !row?"The linked series is unavailable.":
    row.endDate&&row.endDate<today?"This series has ended.":
    !row.active?"This series is paused.":null;

  return <div className="archived-activity-note">
    <p>This cancelled activity is archived. It keeps its original title for the record. {reason}</p>
    {row&&!reason&&<>
      <p>Active series · <strong>{row.title}</strong></p>
      <button type="button" className="btn" onClick={()=>goToPlanningSection(seriesRowId(row.id))}>
        Go to active series
      </button>
    </>}
  </div>;
}
