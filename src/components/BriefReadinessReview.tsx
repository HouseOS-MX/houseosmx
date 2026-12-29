'use client';
import {useMemo} from 'react';
import {briefReadiness} from '@/domain/brief-readiness';
import type {CalendarEvent,EventPlan,ToolsState} from '@/domain/tools';
import type {EventRoleSchedule} from '@/domain/event-role-schedule';
import type {ReviewIssue} from '@/domain/brief-review-types';
import './brief-readiness.css';

type Props={
 plan:EventPlan;event?:CalendarEvent;schedule?:EventRoleSchedule;roster?:ToolsState;
 locked:boolean;unconfirmed:boolean;onTask:(issue:ReviewIssue)=>void;
};

function follow(item:ReviewIssue,onTask:Props['onTask']){
 const root=document.getElementById('brief-controls');
 if(!root)return;
 if(['task','stage','timing','owner','workstreamOwner'].includes(item.target)){onTask({...item});return;}
 const find=(selector:string)=>root.querySelector<HTMLElement>(selector);
 const measure=Array.from(root.querySelectorAll<HTMLElement>('[data-review-measure]')).find(el=>el.dataset.reviewMeasure===item.rowId);
 const fields:Partial<Record<ReviewIssue['target'],string>>={
  add:'[data-review-add]',contingencies:'[aria-label="Contingencies"]',promise:'[aria-label="Guest promise"]',
  security:'[aria-label="Security plan"]',audience:'[aria-label="Guest access"]',lead:'[aria-label="Select Event Lead"]',
  basics:'[data-review-basics]',plan:'.event-execution-plan'
 };
 const destination=item.target==='measure'?(measure?.querySelector<HTMLElement>('button')||measure):find(fields[item.target]||'#brief-1');
 const field=destination||find(item.target==='lead'?'[data-review-lead]':'.event-execution-plan')||root;
 field.focus({preventScroll:true});
 field.scrollIntoView({block:'center'});
}

export default function BriefReadinessReview({plan,event,schedule,roster,locked,unconfirmed,onTask}:Props){
 const items=useMemo(()=>briefReadiness(plan,event,schedule,roster),[plan,event,schedule,roster]);
 const critical=items.filter(i=>i.severity==='critical').length;
 const status=critical?'Critical information missing':items.length||unconfirmed?'Needs attention':'Complete';
 const entry=(item:ReviewIssue)=><button type="button" className={'brief-finding '+item.severity} key={item.key}
  onClick={()=>follow(item,onTask)}>
  <strong>{item.severity==='critical'?'Critical':'Review'}</strong><span>{item.message}</span><b aria-hidden="true">→</b>
 </button>;
 const staffing=items.filter(i=>i.target==='lead'||i.key.includes('-shift-')||i.key==='no-roster');
 const main=items.filter(i=>!staffing.includes(i));
 return <section id="brief-review" aria-label="Brief Readiness Review" tabIndex={-1}
  className={'brief-check '+(critical?'critical':items.length||unconfirmed?'warning':'complete')}>
  <header><h3>Brief Readiness Review</h3><span role="status">{status}</span></header>
  <p>{unconfirmed?'Saved plan unconfirmed. Refresh to check the latest version. ':''}
   {items.length?critical+' critical · '+(items.length-critical)+' to review. Select a finding to open the field.':'No planning gaps detected.'}
   {' '}{locked?'Read-only. Changes require an authorized editor or a new standard revision.':'Checks the fields shown here. Save edits in Builder.'}</p>
  {main.slice(0,4).map(entry)}
  {main.length>4&&<details><summary>More planning checks ({main.length-4})</summary>{main.slice(4).map(entry)}</details>}
  {staffing.length>0&&<details><summary>Staffing to verify ({staffing.length})</summary>{staffing.map(entry)}</details>}
  <small>{!event?'Schedule checks run on dated briefs. ':''}This review is separate from event-day Go / No-Go.</small>
 </section>;
}
