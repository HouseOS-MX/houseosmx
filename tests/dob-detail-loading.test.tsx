import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {useDobDetails,DOB_DETAIL_TIMEOUT_MS} from '@/lib/use-dob-details';
import type {DobDetailResponse} from '@/components/BirthdayCoverageBridge';
import {projectCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {dobGuest,dobSnapshot,dobToday} from './fixtures/dob-population';

const date='2026-11-02',at=Date.parse('2026-11-02T14:00:00Z');
const makeDetail=():DobDetailResponse=>{
 const guests=[dobGuest('known','1990-01-01',{checkIn:date}),dobGuest('missing',null,{guestName:'Synthetic missing Ada',checkIn:date})];
 const coverage=projectCurrentDobCoverage(dobToday(guests,1,new Date(at).toISOString(),date),dobSnapshot(guests,{complete:false,stamp:new Date(at).toISOString(),serviceDate:date})).coverage;
 return{ok:true,propertyId:'8335835769864192',date,asOf:new Date(at).toISOString(),coverage:{...coverage,dobCoverage:coverage},missingGuests:[{guestID:'missing',guestName:'Synthetic missing Ada',reservationID:'r-missing',checkIn:date,checkOut:'2026-12-01',dobStatus:'MISSING',checkInAudit:{reservationID:'r-missing',checkedInAt:null,actorID:null,actorType:null,actorName:null,attribution:'UNAVAILABLE'}}],identifiedMissingCount:1,unattributedMissingCount:1,tracking:{status:'NOT_CHECKED',detail:'Not changed'},attributionStatus:'PENDING',governedRequirement:null};
};
function context(body=makeDetail()){const c=body.coverage.dobCoverage!;return{ok:true,propertyId:body.propertyId,date:body.date,asOf:new Date().toISOString(),basis:{populationAsOf:c.populationAsOf,dobEvidenceAsOf:c.dobEvidenceAsOf,dobAttemptAsOf:c.dobAttemptAsOf},actors:{'r-missing':{reservationID:'r-missing',checkedInAt:null,actorID:null,actorType:null,actorName:null,attribution:'HISTORY_NOT_CAPTURED'}},tracking:{status:'ACTIVE',detail:'Existing configuration'},attributionStatus:'AVAILABLE',governedRequirement:null}}
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done});return{promise,resolve}}
let view:ReactTestRenderer|undefined,last:ReturnType<typeof useDobDetails>;
type Props={open?:boolean;enabled?:boolean;scope?:string;calendarDate?:string};
function Probe({open=true,enabled=true,scope='Owner:property:date',calendarDate=date}:Props){last=useDobDetails({open,enabled,scope,date:calendarDate});return <span>{last.detail?.missingGuests.map(g=>g.guestName).join(',')??'Unavailable'}</span>}
const mount=async(props:Props={})=>{await act(async()=>{view=create(<Probe {...props}/>)});};
const update=async(props:Props)=>act(async()=>view!.update(<Probe {...props}/>));
const mainCalls=()=>vi.mocked(fetch).mock.calls.filter(([url])=>!String(url).includes('view=attribution'));
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(at);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.includes('view=attribution')?context():makeDetail())))});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();vi.useRealTimers()});

describe('bounded canonical DOB detail lifetime',()=>{
 it('returns the list while optional attribution is still pending',async()=>{
  const optional=deferred<Response>();
  vi.stubGlobal('fetch',vi.fn((url:string)=>url.includes('view=attribution')?optional.promise:Promise.resolve(Response.json(makeDetail()))));
  await mount();expect(last.detail?.missingGuests[0].guestName).toBe('Synthetic missing Ada');expect(last.loading).toBe(false);expect(mainCalls()).toHaveLength(1);
  await act(async()=>optional.resolve(Response.json(context())));expect(last.detail?.tracking.status).toBe('ACTIVE');
 });
 it('keeps valid rows and source timestamps during refresh and coalesces repeated refresh attempts',async()=>{
  await mount();const next=deferred<Response>(),sourceAt=last.detail!.coverage.dobCoverage!.populationAsOf;
  vi.mocked(fetch).mockImplementation((url)=>String(url).includes('view=attribution')?Promise.resolve(Response.json(context())):next.promise);
  await act(async()=>{last.refresh();last.refresh();last.refresh()});
  expect(mainCalls()).toHaveLength(2);expect(last.loading).toBe(true);expect(last.detail?.missingGuests).toHaveLength(1);expect(last.detail?.coverage.dobCoverage?.populationAsOf).toBe(sourceAt);
  await act(async()=>next.resolve(Response.json(makeDetail())));expect(last.loading).toBe(false);expect(last.detail?.missingGuests).toHaveLength(1);
 });
 it('retains confirmed rows on failure, exposes retry feedback and accepts a successful retry',async()=>{
  await mount();vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:false,error:'Canonical source unavailable'},{status:502}));
  await act(async()=>last.refresh());expect(last.error).toContain('Canonical source unavailable');expect(last.detail?.missingGuests).toHaveLength(1);
  await act(async()=>last.refresh());expect(last.error).toBeNull();expect(last.detail?.missingGuests).toHaveLength(1);
 });
 it('bounds an unresponsive initial read even when the fetch mock ignores cancellation',async()=>{
  let signal:AbortSignal|undefined;vi.stubGlobal('fetch',vi.fn((_url,_init)=>{signal=_init?.signal as AbortSignal;return new Promise(()=>{})}));
  await mount();expect(last.loading).toBe(true);
  await act(async()=>{await vi.advanceTimersByTimeAsync(DOB_DETAIL_TIMEOUT_MS+1)});expect(signal?.aborted).toBe(true);expect(last.loading).toBe(false);expect(last.error).toContain('timed out');expect(last.detail).toBeNull();
 });
 it('bounds optional-provider failure without erasing the canonical list',async()=>{
  vi.stubGlobal('fetch',vi.fn((url:string)=>url.includes('view=attribution')?new Promise(()=>{}):Promise.resolve(Response.json(makeDetail()))));
  await mount();await act(async()=>{await vi.advanceTimersByTimeAsync(6001)});expect(last.loading).toBe(false);expect(last.detail?.missingGuests).toHaveLength(1);expect(last.detail?.optionalError).toContain('attribution is unavailable');
 });
 it('shows cached valid rows immediately on reopening while checking canonical state again',async()=>{
  await mount();await update({open:false});const next=deferred<Response>();vi.mocked(fetch).mockImplementation(()=>next.promise);
  await update({open:true});expect(last.detail?.missingGuests).toHaveLength(1);expect(last.loading).toBe(true);expect(mainCalls()).toHaveLength(2);
 });
 it('does not leave an abandoned optional read labelled in progress after refresh fails',async()=>{
  vi.stubGlobal('fetch',vi.fn((url:string)=>url.includes('view=attribution')?new Promise(()=>{}):Promise.resolve(Response.json(makeDetail()))));
  await mount();expect(last.detail?.attributionStatus).toBe('PENDING');
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:false,error:'Canonical refresh unavailable'},{status:502}));
  await act(async()=>last.refresh());expect(last.detail?.missingGuests).toHaveLength(1);expect(last.detail?.attributionStatus).toBe('UNAVAILABLE');expect(last.error).toContain('Canonical refresh unavailable');
 });
 it('cancels on close and ignores late obsolete data after a new opening',async()=>{
  const old=deferred<Response>();let oldSignal:AbortSignal|null=null;
  vi.stubGlobal('fetch',vi.fn((_url,init)=>{oldSignal=init?.signal as AbortSignal;return old.promise}));
  await mount();await update({open:false});expect(oldSignal!.aborted).toBe(true);
  vi.mocked(fetch).mockImplementation(async(url)=>Response.json(String(url).includes('view=attribution')?context():makeDetail()));
  await update({open:true});const expected=last.detail;
  await act(async()=>old.resolve(Response.json({...makeDetail(),missingGuests:[]})));expect(last.detail).toBe(expected);
 });
 it.each(['permission','property','identity','date'])('cancels obsolete %s scope and never exposes its cached names',async reason=>{
  await mount();const pending=deferred<Response>();let signal:AbortSignal|undefined;
  vi.mocked(fetch).mockImplementation((_url,init)=>{signal=init?.signal as AbortSignal;return pending.promise});
  await act(async()=>last.refresh());
  const obsoleteSignal=signal;
  await update({scope:reason+'-new',enabled:reason!=='permission',calendarDate:reason==='date'?'2026-11-03':date});
  expect(obsoleteSignal?.aborted).toBe(true);expect(last.detail).toBeNull();expect(JSON.stringify(view!.toJSON())).not.toContain('Synthetic missing Ada');
 });
 it('purges the prior access lifetime before the same identity is verified again',async()=>{
  await mount();await update({open:false,enabled:false,scope:'paused'});
  vi.mocked(fetch).mockImplementation(()=>new Promise(()=>{}));
  await update({open:true,enabled:true,scope:'Owner:property:date'});expect(last.detail).toBeNull();
 });
 it.each([401,403])('clears retained rows on HTTP %i instead of exposing a stale authorized list',async status=>{
  await mount();vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:false,error:'Access denied'},{status}));
  await act(async()=>last.refresh());expect(last.detail).toBeNull();expect(last.denied).toBe(true);expect(last.error).toBe('Access denied');
 });
 it('also clears rows if optional-context access is denied after the main read',async()=>{
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('view=attribution')?Response.json({ok:false,error:'Access denied'},{status:403}):Response.json(makeDetail())));
  await mount();expect(last.detail).toBeNull();expect(last.denied).toBe(true);
 });
 it('does not renew the ten-minute population lifetime when a response or attribution arrives',async()=>{
  await mount();await act(async()=>{await vi.advanceTimersByTimeAsync(600001)});expect(last.detail).toBeNull();expect(last.error).toContain('expired');
 });
 it.each(['date','property','missing-list','count','unknown'])('rejects a corrupt or wrong-boundary %s response without inventing a complete empty list',async kind=>{
  const body:any=makeDetail();if(kind==='date')body.date='2026-11-01';if(kind==='property')body.propertyId='OTHER';if(kind==='missing-list')delete body.missingGuests;if(kind==='count')body.missingGuests=[];if(kind==='unknown')body.coverage.dobCoverage.dobUnresolved=null;
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json(body)));await mount();expect(last.detail).toBeNull();expect(last.error).toBeTruthy();expect(JSON.stringify(view!.toJSON())).not.toContain('Synthetic missing Ada');
 });
 it('does not attach optional data from a different canonical population',async()=>{
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.includes('view=attribution')?{...context(),basis:{...context().basis,populationAsOf:'2026-11-01T00:00:00Z'}}:makeDetail())));
  await mount();expect(last.detail?.missingGuests).toHaveLength(1);expect(last.detail?.tracking.status).toBe('UNAVAILABLE');expect(last.detail?.optionalError).toBeTruthy();
 });
});
