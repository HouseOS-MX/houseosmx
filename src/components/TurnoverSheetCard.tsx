'use client';
import {useEffect,useState} from 'react';
import {turnoverSheetTime} from '@/domain/turnover-sheet-time';
import styles from './FrontDeskToday.module.css';

type Summary = {date:string;state:'scheduled'|'unavailable'} |
    {date:string;state:'current';originalTime?:string;sourceAsOf:string;added:number;removed:number;checkAdded?:number;checkRemoved?:number;review?:number;partial?:boolean};

export function TurnoverSheetCard({date,refreshKey,now,enabled}:{date:string;refreshKey:string;now:number;enabled:boolean}){
    const [summary,setSummary]=useState<Summary|null>(null);
    useEffect(()=>{
        if(!enabled)return;
        const controller=new AbortController();
        async function read(){
            try{
                const response=await fetch('/api/front-desk/turnover-report?view=summary',{cache:'no-store',signal:controller.signal});
                if(!response.ok)throw Error();
                const data:Summary=await response.json();
                if(!controller.signal.aborted)setSummary(data);
            }catch{
                if(!controller.signal.aborted)setSummary({date,state:'unavailable'});
            }
        }
        void read();
        return ()=>controller.abort();
    },[date,enabled,refreshKey]);

    let message='Checking turnover list…';
    let changed=false;
    if(enabled&&summary?.date===date){
        if(summary.state==='scheduled')message=`Sheet scheduled for ${turnoverSheetTime()} a.m.`;
        else if(summary.state==='current'&&now-Date.parse(summary.sourceAsOf)<=300000){
            const changes=[];
            if(summary.added)changes.push(`${summary.added} ${summary.added===1?'bed':'beds'} added`);
            if(summary.removed)changes.push(`${summary.removed} off the list`);
            if(summary.checkAdded)changes.push(`${summary.checkAdded} condition check${summary.checkAdded===1?'':'s'} added`);
            if(summary.checkRemoved)changes.push(`${summary.checkRemoved} condition check${summary.checkRemoved===1?'':'s'} removed`);
            changed=changes.length>0;
            message=`${changed?changes.join(' · '):'No changes'} since ${summary.originalTime??'11'} a.m.`;
            if(summary.review)message+=` · ${summary.review} for Front Desk review`;
            if(summary.partial)message+=' · Check Cloudbeds for missing units';
            changed=changed||!!summary.review||!!summary.partial;
        }else message='List changes unconfirmed';
    }
    return <section className={`card ${styles.turnoverSheet}`}>
        <div className="cardhead"><h3>Housekeeping turnover report</h3><span>Daily at {turnoverSheetTime()} a.m. · Mexico City</span></div>
        <div className={styles.turnoverSheetActions}>
            <span role="status" className={changed?styles.turnoverChanged:undefined}>{message}</span>
            <a className="btn primary" href="/api/front-desk/turnover-report" target="_blank" rel="noopener">View and print turnover sheet</a>
        </div>
    </section>;
}
