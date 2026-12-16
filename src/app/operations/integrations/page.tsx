"use client";

import {useEffect,useState} from "react";
import {sourceRegistry} from "@/config/integrations/source-registry";
import {pollVisibleJson} from "@/lib/poll-visible-source";
import type {IntegrationHealthRow as Row} from "@/server/integration-health";
import s from "./health.module.css";

type Health={ok:true;asOf:string;rows:Row[];summary:{live:number;partial:number;unavailable:number}};
const clock=new Intl.DateTimeFormat("en-US",{
  timeZone:"America/Mexico_City",month:"short",day:"numeric",year:"numeric",
  hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"
});
function stamp(value:string|null){
  return value && Number.isFinite(Date.parse(value)) ? clock.format(new Date(value)) : "Not reported";
}

const impact:Record<string,string>={
  "house-db":"Check that recent changes were saved before entering them again.",
  "cloudbeds-pms":"Confirm room assignments and occupancy in Cloudbeds.",
  "cloudbeds-reporting":"Check the daily financial report in Cloudbeds before using revenue totals.",
  "cloudbeds-accounting":"Check the affected accounting figures in Cloudbeds before reconciling.",
  "cloudbeds-guests":"Confirm guest details in Cloudbeds before acting on them.",
  "cloudbeds-business":"Confirm booking mix and balances in Cloudbeds.",
  "cloudbeds-sync":"Check the individual Cloudbeds feeds before relying on synced data.",
  "parrot":"Confirm orders and sales in Parrot before closing the bar.",
  "canonical-consistency":"Compare the affected figures with the original records before acting."
};
const priority={UNAVAILABLE:0,STALE:1,PARTIAL:2,LIVE:3};
const pending=(r:Row)=>r.status==="UNAVAILABLE" && r.source && sourceRegistry[r.source]?.state==="NOT_AVAILABLE_YET";

function Connection({row,planned=false}:{row:Row;planned?:boolean}){
  const review=!planned && row.status!=="LIVE";
  return <li className={s.item}>
    <details>
      <summary>
        <span className={s.name}>{row.label.replace(/ · canonical$/,"")}</span>
        <span className={s.badge} data-state={planned?"planned":row.status}>{planned?"Not connected":row.status}</span>
        {!planned && <span className={s.time}>Last success <b>{stamp(row.lastSuccess)}</b></span>}
        {review && <span className={s.advice}>{impact[row.key] || "Confirm the affected information at its source."}</span>}
      </summary>
      <div className={s.detail}>
        <p>{row.message}</p>
        <dl>
          <div><dt>Source</dt><dd>{row.label}</dd></div>
          <div><dt>Reported status</dt><dd>{row.status}</dd></div>
          <div><dt>Service date</dt><dd>{row.serviceDate || "Not reported"}</dd></div>
          <div><dt>Response time</dt><dd>{row.latencyMs==null?"Not reported":row.latencyMs+" ms"}</dd></div>
          {planned && <div><dt>Last success</dt><dd>{stamp(row.lastSuccess)}</dd></div>}
        </dl>
      </div>
    </details>
  </li>;
}

export default function IntegrationsPage(){
  const [health,setHealth]=useState<Health|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>pollVisibleJson<Health>(
    "/api/integrations/health",60_000,"Integration health unavailable",setHealth,setError
  ),[]);
  const rows=health?.rows ?? [];
  const planned=rows.filter(pending);
  const live=rows.filter(r=>r.status==="LIVE");
  const review=rows.filter(r=>r.status!=="LIVE" && !pending(r)).sort((a,b)=>priority[a.status]-priority[b.status]);
  const total=review.length+live.length;
  return <div className={s.page}>
    <header>
      <div><div className="eyebrow">System memory</div><h1>Integration health</h1></div>
      <p>Mexico City time · Updates every minute while open</p>
    </header>
    {error ? <section role="alert" className={s.notice}>
      <h2>Current status unavailable</h2>
      <p>{error}</p>
      {health && <p>Previous check · {stamp(health.asOf)}</p>}
      <p>Check the original systems directly. House OS will try again automatically.</p>
    </section> : !health ? <p role="status">Checking connections…</p> :
    !rows.length ? <p role="status" className={s.notice}>No results returned. Connection status is unknown.</p> :
    <>
      <section className={s.overview} aria-label="Connection summary">
        <div>
          <h2 role="status">{review.length ? review.length+(review.length===1?" check needs attention":" checks need attention") :
            total ? "All active checks are live" : "No active checks reported"}</h2>
          <p>Last check · {stamp(health.asOf)}</p>
        </div>
        <div className={s.totals}>
          <div><strong>{live.length}</strong> Live</div>
          <div><strong>{review.length}</strong> Needs attention</div>
          <div><strong>{planned.length}</strong> Planned</div>
        </div>
      </section>
      {review.length>0 && <section className={s.group}>
        <h2>Needs attention</h2>
        <p>Open a check to see the source details. If the problem persists, share them with House OS support.</p>
        <ul>{review.map(row=><Connection key={row.key} row={row}/>)}</ul>
      </section>}
      {live.length>0 && <section className={s.group}>
        <h2>Live checks</h2>
        <ul>{live.map(row=><Connection key={row.key} row={row}/>)}</ul>
      </section>}
      {planned.length>0 && <section className={s.group}>
        <h2>Planned connections</h2>
        <p>These services have yet to be connected. No action is needed from staff.</p>
        <ul>{planned.map(row=><Connection key={row.key} row={row} planned/>)}</ul>
      </section>}
      <details className={s.guide}>
        <summary>What the statuses mean</summary>
        <p><b>Live</b> · The check passed within its expected time window.</p>
        <p><b>Stale</b> · The last successful update is older than expected.</p>
        <p><b>Partial</b> · Some information is missing or checks disagree.</p>
        <p><b>Unavailable</b> · House OS could not confirm the source. This includes services awaiting connection.</p>
        <p>Reported totals · {health.summary.live} live · {health.summary.partial} partial or stale · {health.summary.unavailable} unavailable</p>
      </details>
    </>}
  </div>;
}
