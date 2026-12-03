'use client';
import {InspectionDaySummary} from './InspectionDaySummary';
import type {TurnoverProgressStats} from '@/domain/turnover-progress';
import type {DailyInspectionSummary} from '@/domain/staff-overview';
export function TurnoverProgressCard({stats,mode='overview',date,sourceState,failed=false,invalidatedVerified=0,loading=false,inspections,inspectionDate,inspectionPending=false,retained=false,now}:{stats:TurnoverProgressStats;mode?:'overview'|'housekeeping';date?:string;sourceState:string;failed?:boolean;invalidatedVerified?:number;loading?:boolean;inspections?:DailyInspectionSummary;inspectionDate?:string;inspectionPending?:boolean;retained?:boolean;now?:number}){
 if(mode==='overview')return <section className="card turnover-progress311 turnover-progress-compact311" aria-label="Today's bed inspections"><InspectionDaySummary summary={inspections} date={inspectionDate} pending={inspectionPending} retained={retained} now={now} testId="overview-inspection-day-summary"/></section>;
 const queue=date?{date}:null,sync={status:sourceState};
 return (    <section className="card turnover-progress311 turnover-progress-expanded311">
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
        <div className={`priority ${stats.sameDay?"attention":""}`}><span>Same-day arrivals</span><b>{loading?"—":stats.sameDay}</b></div><div className={`risk ${stats.atRisk?"attention":""}`}><span>At risk</span><b>{loading?"—":stats.atRisk}</b></div>
      </div>
    </section>);}
