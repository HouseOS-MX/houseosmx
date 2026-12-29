"use client";
import Link from "next/link";
import type {BuilderSeries} from "@/domain/event-builder-navigation";
import {eventCommandHref,recurrenceDescription} from "@/domain/event-builder-navigation";

export function RecurringActivityBuilder({entry}:{entry:BuilderSeries}){
  const {series,standard,occurrences}=entry,definition=standard?.activityDefinition;
  const standardHref="/tools/events?create=activity-standard&standard="+encodeURIComponent(series.activityStandardId)+"&returnSeries="+encodeURIComponent(series.id);
  return <section className="card tool-full" aria-label="Recurring Activity">
    <div className="cardhead"><h3>{series.title}</h3><span className={`tool-status ${series.active?"published":"archived"}`}>{series.active?"ACTIVE SERIES":"PAUSED SERIES"}</span></div>
    <p>{recurrenceDescription(series)}</p>
    <p><strong>Pinned Activity Standard v{series.activityStandardVersion}</strong>{standard?` · ${standard.title}`:" · unavailable"}</p>
    <p>Skipped dates: {series.skippedDates.length?series.skippedDates.join(", "):"none"}. Generated through {series.generatedThrough||"not yet generated"}.</p>
    <p className="policy">The Standard defines the recurring Activity. Each date has its own execution, results and debrief in Event Command. Publishing a newer Standard does not change this series or its existing occurrences.</p>
    <div className="buttonrow">{definition&&<a className="btn" href={standardHref}>Open pinned Activity Standard v{series.activityStandardVersion}</a>}<Link className="btn" href={"/tools/calendar?date="+encodeURIComponent(series.startDate)}>View recurrence in House Calendar</Link></div>
    {definition?<section aria-label="Core Activity brief" style={{marginTop:16}}>
      <h4>Core Activity brief · Standard v{series.activityStandardVersion}</h4>
      <p>{definition.start}–{definition.end} · {definition.location} · Owner: {definition.owner}</p>
      <strong>Intention</strong><p>{definition.intention||"Not recorded"}</p>
      <strong>Guest promise</strong><p>{definition.guestPromise||"Not recorded"}</p>
      <strong>Planning notes</strong><p>{definition.notes||"Not recorded"}</p>
      <p className="policy">Open the pinned Standard for the complete planning brief and governed Standard workflow.</p>
    </section>:<p role="alert">The pinned Activity Standard is unavailable. Existing dated records remain listed below; no replacement Standard or occurrence is created.</p>}
    <details style={{marginTop:16}}>
      <summary>Dated occurrences · {occurrences.length}</summary>
      <p className="policy">Future and historical dates remain separate. Open the specific date for execution and learning.</p>
      <div className="rows">{occurrences.map(event=><div className="row" key={event.id}>
        <div><b>{event.date} · {event.title}</b><p>{event.start}–{event.end} · Standard v{event.activityStandardVersion??"unavailable"} · {event.briefArchive?"ARCHIVED BRIEF":event.status.replaceAll("_"," ")}{event.recurrenceOverride?" · individually edited":""}</p></div>
        <div className="buttonrow">
        {!event.briefArchive&&<Link className="btn" href={'/tools/events?event='+encodeURIComponent(event.id)}>Review brief · {event.date}</Link>}
        <Link className="btn" href={eventCommandHref(event)}>Open Event Command · {event.date}</Link></div>
      </div>)}</div>
      {!occurrences.length&&<p>No dated occurrences are currently stored for this series. View recurrence in House Calendar.</p>}
    </details>
  </section>;
}
