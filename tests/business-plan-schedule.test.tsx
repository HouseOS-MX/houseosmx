import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({})}));
import imported from '@/config/properties/apapacho-q4-plan-import.json';
import {withBusinessPlanReview} from '@/server/business-plan-review';
import {businessPlanReview,type BusinessPlanSnapshot,type PlanScheduleAssessment} from '@/domain/business-plan';
import {BusinessPlanSummary} from '@/components/BusinessPlanCard';
// These cases continue to protect the original proof-based fallback when no
// separately reviewed Planner reading is available.
const source=()=>{const snapshot=withBusinessPlanReview(structuredClone(imported) as BusinessPlanSnapshot);delete snapshot.review!.plannerProgress;return snapshot;};
const assessment=(state:PlanScheduleAssessment['state']='ON_TRACK'):PlanScheduleAssessment=>({state,periodStart:'2026-11-22',periodEnd:'2026-11-28',asOf:'2026-11-22T18:00:00Z',reason:'Synthetic reviewed execution evidence',proof:[{text:'Synthetic matching acceptance observation',source:'Isolated review',url:'/operations/overview',asOf:'2026-11-22T17:00:00Z'}]});
function reviewed(value=assessment()){
 const snapshot=source(),period=snapshot.periods.find(p=>p.start==='2026-11-22')!;
 snapshot.review!.periods[period.number]={outcome:period.title,managementAction:'Synthetic existing responsibility',comparison:[],impact:[],schedule:value};return snapshot;
}
it('keeps the actual current-period assessment neutral despite future deadlines, imported status or financial gains',()=>{
 const snapshot=source(),before=JSON.stringify(snapshot),review=businessPlanReview(snapshot,'2026-11-22');
 expect(review.schedule).toMatchObject({state:'AWAITING_CONFIRMATION',daysRemaining:6,asOf:'2026-11-21T23:14:00Z',proof:[]});
 snapshot.tasks.forEach(t=>t.status='Completed');expect(businessPlanReview(snapshot,'2026-11-22').schedule.state).toBe('AWAITING_CONFIRMATION');expect(review.outcomes?.items[0].result).toContain('+31.9%');expect(before).not.toBe(JSON.stringify(snapshot));expect(imported.tasks.every(t=>t.status!=='Completed')).toBe(true);
});
it.each([['2026-11-22',6],['2026-11-27',1],['2026-11-28',0]])('uses calendar days within the existing roadmap period on %s', (date,days)=>{
 expect(businessPlanReview(source(),date).schedule.daysRemaining).toBe(days);
 const html=renderToStaticMarkup(<BusinessPlanSummary snapshot={source()} operatingDate={date}/>);expect(html).toContain('Awaiting confirmation');expect(html).toContain(days===0?'Due today':`${days} calendar day${days===1?'':'s'} to due date`);expect(html).not.toContain('role="progressbar"');
});
it.each(['ON_TRACK','AT_RISK','BEHIND'] as const)('renders %s only with explicit matching dated review and proof',state=>{
 const snapshot=reviewed(assessment(state)),review=businessPlanReview(snapshot,'2026-11-22');expect(review.schedule.state).toBe(state);expect(review.schedule.asOf).toBe('2026-11-22T18:00:00Z');
 const html=renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate="2026-11-22"/>);expect(html).toContain(`data-plan-schedule="${state}"`);expect(html).toContain(state==='ON_TRACK'?'On track':state==='AT_RISK'?'At risk':'Behind');expect(html).toContain('Synthetic matching acceptance observation');expect(html).toContain('Manual update');
});
it.each(['wrong-period','missing-proof','old-proof','future-assessment','future-proof','invalid-clock','empty-reason','unsupported-state'])('does not assess a %s claim',scenario=>{
 const a=assessment();if(scenario==='wrong-period')a.periodStart='2026-11-15';if(scenario==='missing-proof')a.proof=[];if(scenario==='old-proof')a.proof[0].asOf='2026-11-21T18:00:00Z';if(scenario==='future-assessment')a.asOf='2026-11-23T18:00:00Z';if(scenario==='future-proof')a.proof[0].asOf='2026-11-22T19:00:00Z';if(scenario==='invalid-clock')a.asOf='invalid';if(scenario==='empty-reason')a.reason=' ';if(scenario==='unsupported-state')(a as any).state='Completed';
 expect(businessPlanReview(reviewed(a),'2026-11-22').schedule.state).toBe('AWAITING_CONFIRMATION');
});
it('does not reuse the previous period assessment after the next roadmap period begins',()=>{
 const snapshot=reviewed(assessment('BEHIND'));const next=businessPlanReview(snapshot,'2026-11-29');expect(next.period?.start).toBe('2026-11-29');expect(next.schedule.state).toBe('AWAITING_CONFIRMATION');expect(next.schedule.daysRemaining).toBe(6);
});
it.each([null,'2026-02-30','invalid','2027-01-01'])('leaves time unknown for an unavailable date/period %s',date=>{
 const snapshot=source(),review=businessPlanReview(snapshot,date);expect(review.schedule.daysRemaining).toBeNull();expect(review.schedule.state).toBe('AWAITING_CONFIRMATION');expect(()=>renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate={date}/>)).not.toThrow();
});
it('retains original source/evidence bytes across readback and calendar changes without new reads',()=>{
 const snapshot=source(),before=JSON.stringify(snapshot),request=vi.fn(()=>{throw Error('No extra requests')});vi.stubGlobal('fetch',request);
 try{for(const date of ['2026-11-22','2026-11-23'])renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate={date}/>);expect(JSON.stringify(snapshot)).toBe(before);expect(request).not.toHaveBeenCalled();}finally{vi.unstubAllGlobals()}
});
