'use client';
import type {TurnoverProgressStats} from '@/domain/turnover-progress';
export function TurnoverProgressCard({stats,mode='overview',date,sourceState,failed=false,invalidatedVerified=0,loading=false}:{stats:TurnoverProgressStats;mode?:'overview'|'housekeeping';date?:string;sourceState:string;failed?:boolean;invalidatedVerified?:number;loading?:boolean}){const queue=date?{date}:null,sync={status:sourceState};return (    <section className={`card turnover-progress311 ${mode==="housekeeping"?"turnover-progress-expanded311":"turnover-progress-compact311"}`}>
      <div className="turnover-progress-head311">
        <div><span>Today · turnover progress</span><b>{loading?(failed?"Turnover source unavailable":"Refreshing turnover queue"):stats.total?`${stats.ready} / ${stats.total} READY · ${stats.percent===null?"UNKNOWN":stats.percent+"%"}`:"No confirmed turnovers today"}</b></div>
        <small>{queue?`${queue.date} · ${failed?"Last confirmed · refresh unavailable":sync.status} · Cloudbeds + House OS`:`Cloudbeds + House OS housekeeping queue`}</small>
      </div>
      <div className="turnover-progress-track311" role="progressbar" aria-label="Verified turnover progress" aria-valuemin={0} aria-valuemax={stats.total||0} aria-valuenow={stats.unknown?undefined:stats.ready} aria-valuetext={stats.unknown?`${stats.unknown} turnover readiness unknown`:stats.total?`${stats.ready} of ${stats.total} turnovers verified ready`:"No turnovers loaded"}>
        <div className="turnover-progress-fill311" style={{width:`${stats.percent??0}%`}}/>
      </div>
      <div className="turnover-progress-stages311">
        <div><span>Waiting</span><b>{loading?"—":stats.waiting}</b></div>
        <div><span>Cleaning</span><b>{loading?"—":stats.cleaning}</b></div>
        <div><span>Inspection</span><b>{loading?"—":stats.inspection}</b></div>
        <div className="ready"><span>Ready</span><b>{loading?"—":stats.ready}</b></div>
        {mode==="housekeeping"&&<><div className={`priority ${stats.sameDay?"attention":""}`}><span>Same-day arrivals</span><b>{loading?"—":stats.sameDay}</b></div><div className={`risk ${stats.atRisk?"attention":""}`}><span>At risk</span><b>{loading?"—":stats.atRisk}</b></div></>}
      </div>
      {mode==="overview"&&<div className="turnover-progress-foot311"><span>{loading?(failed?"No confirmed turnover state available":"Waiting for confirmed turnover state"):stats.unknown?`${stats.unknown} turnover readiness unknown pending governed linkage`:invalidatedVerified?`${invalidatedVerified} previous READY state${invalidatedVerified===1?"":"s"} invalidated by a current physical block`:stats.atRisk?`${stats.atRisk} at risk · ${stats.sameDay} same-day arrival${stats.sameDay===1?"":"s"}`:`${stats.sameDay} same-day arrival${stats.sameDay===1?"":"s"} · no turnover currently at risk`}</span><a href="/operations/housekeeping">Open Housekeeping →</a></div>}
    </section>);}
