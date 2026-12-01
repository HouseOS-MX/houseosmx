import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({archives:new Map<string,any>(),archiveFailed:false}));
vi.mock('@/server/parrot-history-read',()=>({getArchivedParrotDays:vi.fn(async()=>{
 if(f.archiveFailed)throw Error('Synthetic archive fence failure');return structuredClone(f.archives);
})}));
import {readAccountingIncome} from '@/server/accounting-income';
import {summarizeExpenses,type ExpenseRow} from '@/domain/accounting-expenses';
import {incomeStatement} from '@/domain/income-statement';
import {IncomeStatement} from '@/components/IncomeStatement';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
const property='8335835769864192',date='2026-11-21',now=new Date('2026-12-01T22:00:00Z');
const original='2026-11-22T06:08:39.460Z',failedAt='2026-11-23T00:18:53.302Z';
const empty=()=>({roomRevenue:null,totalRevenue:null,itemsAndServicesRevenue:null,adjustments:null,adr:null,revpar:null,occupancyPct:null});
const key=(domain:string)=>`canonical:${property}:${domain}`;
function primary(day=date){return{revision:257,state:{schemaVersion:1,domain:`reporting-${day}`,source:'CLOUDBEDS_REPORTING',propertyId:property,serviceDate:day,syncedAt:failedAt,data:{date:day,source:'CLOUDBEDS_DAILY_FINANCIAL',status:'UNAVAILABLE',today:empty(),monthToDate:empty(),forecastToday:empty(),
 message:'Cloudbeds Daily Financial revenue reporting returned no usable revenue values. '+Array(4).fill('Cloudbeds refresh deferred; authoritative confirmation is unavailable.').join(' | '),
 forecastDiagnostics:{requestOutcome:'DEFERRED',admission:'NO_ATTEMPT_REPORTED',attemptCount:0,httpStatus:null,errorReason:'DEADLINE_EXCEEDED',providerSuccess:null,providerErrorPresent:false}}}};}
function retained(day=date,amount=100.25){return{revision:1,state:{schemaVersion:1,domain:`financial-daily-${day}`,source:'CLOUDBEDS_DAILY_FINANCIAL+PARROT_POS',propertyId:property,serviceDate:day,syncedAt:original,data:{schemaVersion:1,property:{id:property},date:day,asOf:original,currency:'MXN',completeness:'PARTIAL',revenue:{roomRevenue:amount,barRevenue:9999,houseRevenue:9999,cloudbedsReportedTotalRevenue:12345,cloudbedsItemsAndServicesRevenue:777},sources:{cloudbeds:{status:'LIVE'},parrot:{status:'UNAVAILABLE'}}}}};}
let docs:Map<string,any>,report:ReturnType<typeof primary>,fact:ReturnType<typeof retained>;
const read=(days=[date],at=now)=>readAccountingIncome(days,docs,property,at);
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);vi.stubGlobal('React',React);vi.stubGlobal('fetch',vi.fn(()=>{throw Error('No provider calls');}));vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);vi.stubEnv('HOUSEOS_PROPERTY_CURRENCY','MXN');report=primary();fact=retained();docs=new Map<string,any>([[key(`reporting-${date}`),report],[key(`financial-daily-${date}`),fact]]);f.archives=new Map([[date,{date,revenue:20,lastSyncAt:'2026-11-23T13:15:00Z'}]]);f.archiveFailed=false;});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals();});
it('reproduces a later all-deferred report masking a same-metric closed room fact; retains its original scope/clock/revision and counts only verified Bar',async()=>{
 const before=structuredClone(docs),result=await read();
 expect(result.evidence.days[0].hostel).toMatchObject({amount:100.25,observedAmount:100.25,state:'CLOSED',confirmedAt:original,revision:1,source:'Retained Cloudbeds room observation · primary read deferred'});
 expect(result.businessIncome).toEqual([{date,hostel:100.25,bar:20}]);expect(result.income[0]).toMatchObject({date,amount:120.25,confirmedAt:original});
 expect(docs).toEqual(before);expect(fetch).not.toHaveBeenCalled();
});
it.each([0,75.5,-25])('gives an authoritative LIVE correction %s precedence over retained history, including zero and negative income',async amount=>{
 Object.assign(report.state.data,{status:'LIVE',today:{...empty(),roomRevenue:amount,totalRevenue:amount}});
 expect((await read()).businessIncome[0].hostel).toBe(amount);
});
it.each(['AUTH_REQUIRED','PARTIAL','REVOKED','UNAVAILABLE'])('does not treat an authoritative/ambiguous %s response as an unattempted read',async status=>{
 Object.assign(report.state.data,{status,message:'Authoritative source unavailable or withdrawn.',forecastDiagnostics:{...report.state.data.forecastDiagnostics,requestOutcome:'FULFILLED',admission:'ATTEMPT_REPORTED',attemptCount:1,httpStatus:200,providerSuccess:true}});
 expect((await read()).businessIncome[0]).toEqual({date,hostel:null,bar:20});
});
it.each(['missing diagnostics','provider attempt','provider error','partial room value','partial total value','missing error','wrong report scope','wrong report property','wrong report date','wrong report currency','wrong report schema','future report clock'])('leaves %s fail-closed instead of trusting unrelated retained data',async kind=>{
 const state:any=report.state,data:any=state.data;
 if(kind==='missing diagnostics')delete data.forecastDiagnostics;
 if(kind==='provider attempt')data.forecastDiagnostics.attemptCount=1;
 if(kind==='provider error')data.forecastDiagnostics.providerErrorPresent=true;
 if(kind==='partial room value')data.today.roomRevenue=0;
 if(kind==='partial total value')data.today.totalRevenue=0;
 if(kind==='missing error')data.message='Cloudbeds Daily Financial revenue reporting returned no usable revenue values.';
 if(kind==='wrong report scope')state.domain='reporting-other';
 if(kind==='wrong report property')state.propertyId='other';
 if(kind==='wrong report date')data.date='2026-11-20';
 if(kind==='wrong report currency')data.currency='USD';
 if(kind==='wrong report schema')state.schemaVersion=2;
 if(kind==='future report clock')state.syncedAt='2026-12-02T00:00:00Z';
 expect((await read()).businessIncome[0].hostel).toBeNull();
});
it.each(['wrong property','wrong date','wrong currency','wrong source','wrong schema','unconfirmed','missing amount','pre-close','future','future embedded clock','newer than failure'])('rejects a retained %s fact',async kind=>{
 const state:any=fact.state,data:any=state.data;
 if(kind==='wrong property')data.property.id='other';
 if(kind==='wrong date')data.date='2026-11-20';
 if(kind==='wrong currency')data.currency='USD';
 if(kind==='wrong source')state.source='OTHER';
 if(kind==='wrong schema')state.schemaVersion=2;
 if(kind==='unconfirmed')data.sources.cloudbeds.status='UNAVAILABLE';
 if(kind==='missing amount')data.revenue.roomRevenue=null;
 if(kind==='pre-close')data.asOf=state.syncedAt='2026-11-22T05:59:59Z';
 if(kind==='future')data.asOf=state.syncedAt='2026-12-02T00:00:00Z';
 if(kind==='future embedded clock')data.asOf='2026-12-02T00:00:00Z';
 if(kind==='newer than failure')data.asOf=state.syncedAt='2026-11-24T00:00:00Z';
 expect((await read()).businessIncome[0].hostel).toBeNull();
});
it('never fills failed/missing Bar from retained combined revenue, and retains verified room zero as zero',async()=>{
 fact.state.data.revenue.roomRevenue=0;f.archiveFailed=true;
 const result=await read();expect(result.businessIncome[0]).toEqual({date,hostel:0,bar:null});expect(result.income[0].amount).toBeNull();expect(result.evidence.archiveReadFailed).toBe(true);
});
it('does not extend recovery to an unfinished current day or future date',async()=>{
 const current=new Date('2026-11-21T22:00:00Z');report.state.syncedAt=fact.state.syncedAt=fact.state.data.asOf='2026-11-21T20:00:00Z';
 expect((await read([date],current)).businessIncome[0].hostel).toBeNull();expect((await read([date],new Date('2026-11-20T22:00:00Z'))).businessIncome[0].hostel).toBeNull();
});
it('reconciles all 30 dates and the main/full-window detail without reclassifying costs or silently changing any other date',async()=>{
 const dates=Array.from({length:30},(_,i)=>`2026-11-${String(i+1).padStart(2,'0')}`);
 for(const day of dates.filter(d=>d!==date)){const r=primary(day);Object.assign(r.state.data,{status:'LIVE',today:{...empty(),roomRevenue:10,totalRevenue:777}});r.state.syncedAt='2026-12-01T06:10:00Z';docs.set(key(`reporting-${day}`),r);f.archives.set(day,{date:day,revenue:2,lastSyncAt:'2026-12-01T13:15:00Z'});}
 const result=await read(dates),rows:ExpenseRow[]=[{id:'SYN-COST',revision:1,classificationId:null,source:'ACCOUNTING',expenseDate:'2026-11-30',amount:40,currency:'MXN',category:expenseTaxonomy[0],description:'Synthetic cost',supplier:'',reference:'',paid:null,paidFromAccount:null,paymentDate:null,paymentRequestId:null,barPurchaseId:null,treatment:'PNL_COST'}];
 const source={propertyId:property,period:'2026-11',currency:'MXN',incomeAllowed:true,summary:summarizeExpenses(rows,'2026-11','MXN',result.income),incomeEvidence:result.evidence};
 const model=incomeStatement(source,'',now),hostel=incomeStatement(source,'HOSTEL',now),bar=incomeStatement(source,'BAR',now);
 expect(result.income.filter(d=>d.date!==date).every(d=>d.amount===12)).toBe(true);
 expect(model).toMatchObject({availableDays:30,requiredDays:30,complete:true,revenue:468.25,recordedCosts:40,recordedResult:428.25});expect(model.partialRecorded.amount).toBe(428.25);
 expect(hostel.revenue).toBe(390.25);expect(bar.revenue).toBe(78);expect(model.revenue).toBe(hostel.revenue!+bar.revenue!);
 const html=renderToStaticMarkup(<IncomeStatement source={source} business="" actorId="synthetic-owner"/>),main=html.match(/<table aria-label="Recorded result">([\s\S]*?)<\/table>/)![1];
 expect(main).toContain('428.25');expect(main).not.toContain('Income missing');expect(html).toContain(original);expect(model.accountingClosed).toBe(false);expect(fetch).not.toHaveBeenCalled();
 source.incomeAllowed=false;expect(incomeStatement(source,'',now).recordedResult).toBeNull();source.incomeAllowed=true;source.currency='USD';expect(incomeStatement(source,'',now).recordedResult).toBeNull();
});
