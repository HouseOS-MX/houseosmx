import {collectionDocument} from './helpers/pnl-collections';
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
it('does not substitute deferred, retained or confirmed room charges for collected payments',async()=>{
 expect((await read()).businessIncome[0]).toMatchObject({hostel:null,bar:20});
 report.state.data.status='LIVE';Object.assign(report.state.data.today,{roomRevenue:1200});
 expect((await read()).businessIncome[0]).toMatchObject({hostel:null,bar:20});
});
it.each([0,75.5,-25])('shows confirmed net collections including zero and net refund days (%s)',async amount=>{
 const doc=collectionDocument(date,amount,original);docs.set(doc.scope,doc);
 expect((await read()).evidence.days[0].hostel).toMatchObject({amount,confirmedAt:original,state:'CLOSED'});
});
it('never promotes a service-date ledger value or a forecast to collected cash',async()=>{
 const doc=collectionDocument(date,200,original);
 docs.set(doc.scope,{...doc,state:{...doc.state,data:{...doc.state.data,cash:null,ledger:{...doc.state.data.cash,basis:'SERVICE_DATE_LEDGER'}}}});
 expect((await read()).businessIncome[0].hostel).toBeNull();
});
it('reconciles all 30 dates and the main/full-window detail without reclassifying costs or silently changing any other date',async()=>{
 const dates=Array.from({length:30},(_,i)=>`2026-11-${String(i+1).padStart(2,'0')}`);
 const paid=collectionDocument(date,100.25,original);docs.set(paid.scope,paid);
 for(const day of dates.filter(d=>d!==date)){const doc=collectionDocument(day,10,'2026-12-01T06:10:00Z');docs.set(doc.scope,doc);f.archives.set(day,{date:day,revenue:2,lastSyncAt:'2026-12-01T13:15:00Z'});}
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
it('uses a reconciled closed-day payment export and prefers a newer confirmed collection',async()=>{
 const scope='pnl-cloudbeds-payment-ledger:'+property+':2026-11';
 const ledger={schemaVersion:1,source:'CLOUDBEDS_PAYMENT_LEDGER',dateBasis:'TRANSACTION_DATETIME_PROPERTY',currency:'MXN',propertyId:property,period:'2026-11',from:date,through:date,confirmedAt:original,exportSha256:'a'.repeat(64),transactionCount:2,totalNetCents:-7500,days:[{date,count:2,netCents:-7500}]};
 docs.set(scope,{scope,revision:1,state:ledger});
 expect((await read()).businessIncome[0]).toMatchObject({hostel:-75,bar:20});
 for(const mutation of [{dateBasis:'SERVICE_DATE'},{propertyId:'other'},{totalNetCents:0},{transactionCount:4},{through:'2026-11-22'},{confirmedAt:date+'T22:00:00Z'}]){
  docs.set(scope,{scope,revision:1,state:{...ledger,...mutation}});
  expect((await read()).businessIncome[0].hostel).toBeNull();
 }
 docs.set(scope,{scope,revision:1,state:ledger});
 const updated=collectionDocument(date,15,failedAt);docs.set(updated.scope,updated);
 expect((await read()).businessIncome[0].hostel).toBe(15);
});
