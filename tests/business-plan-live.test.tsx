import React from 'react';
import {expect,it,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {plannerReading} from '@/domain/business-plan-live';
import {BUSINESS_PLAN_PROPERTY as propertyId,type BusinessPlanSnapshot} from '@/domain/business-plan';
import type {AccessProfile} from '@/config/access/permissions';
import imported from '@/config/properties/apapacho-q4-plan-import.json';
import {withBusinessPlanReview} from '@/server/business-plan-review';
import {BusinessPlanSummary} from '@/components/BusinessPlanCard';
import {readLivePlan,plannerScope} from '@/server/business-plan-live';

const m=vi.hoisted(()=>({get:vi.fn(),sales:vi.fn(),tools:vi.fn(),checks:vi.fn()}));
vi.mock('server-only',()=>({}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({})}));
vi.mock('@/server/house-store',()=>({getSharedDocumentRaw:m.get,readSharedDocumentFields:m.tools}));
vi.mock('@/server/house-scorecard',()=>({sales:m.sales,inspectionEvidence:m.checks,activitiesOn:()=>({activities:[{filed:true,participants:5}]})}));
const profile={permissions:'ALL',properties:[propertyId]} as AccessProfile;
const now=new Date('2026-12-22T04:30:00Z');
const current={observedAt:'2026-12-22T04:00:00Z',total:4,tasks:[
 {title:'Handoff',finish:'2026-12-20',percentComplete:100},
 {title:'Handoff',finish:'2026-12-20',percentComplete:50},
 {title:'No date',finish:null,percentComplete:0},
 {title:'Due tonight',finish:'2026-12-21',percentComplete:0}]};
const state={version:1,period:'2026-Q4',propertyId,current};
it('keeps duplicates, unfinished tasks, CDMX midnight and missing dates distinct',()=>{
 expect(plannerReading(state,now)?.counts).toEqual({completed:1,overdue:1,undated:1,otherOpen:1});
 expect(plannerReading(state,new Date('2026-12-22T06:00:00Z'))?.counts.overdue).toBe(2);
});
it('rejects incomplete, wrong-property, invalid or future data',()=>{
 for(const bad of [{...state,propertyId:'elsewhere'},{...state,period:'2027-Q4'},...[
  {total:3},{observedAt:'2027-01-01'},...[{percentComplete:101},{finish:'2026-02-29'},{title:''}].map(t=>({tasks:current.tasks.map(a=>({...a,...t}))}))
 ].map(p=>({...state,current:{...current,...p}}))])expect(plannerReading(bad,now)).toBeNull();
});
it('uses closed nights and the private log for its bound account only, preserving historical evidence',async()=>{
 m.get.mockImplementation(async(scope:string)=>scope===plannerScope?{scope,state,updatedBy:'apapacho-planner-sync-v1'}:{scope,state:{
  version:1,propertyId,ownerUserId:'bound',entries:[{id:'one',date:'2026-12-18',recordedAt:'2026-12-18',area:'private',issue:'confidential',action:'private',source:'Workbook',classification:'Avoidable',evidence:''}],decisions:[]}});
 m.sales.mockImplementation(async(dates:string[])=>dates.map(date=>({date,net:1000})));
 m.tools.mockResolvedValue({scope:'tools',state:{}});
 m.checks.mockImplementation(async(dates:string[])=>({dates,met:3,total:4}));
 const live=await readLivePlan('bound',profile,now);
 expect(live).toMatchObject({from:'2026-12-14',through:'2026-12-20',stale:false});
 expect(live.outcomes).toHaveLength(5);
 expect(JSON.stringify(live)).not.toContain('confidential');
 const snapshot=withBusinessPlanReview(structuredClone(imported) as BusinessPlanSnapshot);
 const html=renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate="2026-12-21" live={live}/>);
 for(const text of ['Automatic sync','No date','1 owner interventions','7 / 7 debriefs','35 participants','3 / 4 inspected','MX$7,000','MX$119,000','Manual snapshot','1 Dec 2026'])expect(html).toContain(text);
 const other=await readLivePlan('other',profile,now);
 expect(other.outcomes.map(r=>r.area)).not.toContain('Management Independence');
 m.sales.mockRejectedValueOnce(Error('unavailable'));
 const stale=await readLivePlan('bound',profile,new Date('2026-12-24T05:10:00Z'));
 expect(stale.stale).toBe(true);
 expect(stale.outcomes[0].result).toContain('nights confirmed');
 expect(stale.outcomes[0].result).not.toContain('MX$');
 m.sales.mockClear();
 const restricted=await readLivePlan('other',{...profile,permissions:['HOUSE_OVERVIEW_VIEW']},now);
 expect(restricted.outcomes).toEqual([]);
 expect(m.sales).not.toHaveBeenCalled();
});
