import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {assessBirthdaySource,birthdayCountsLabel} from '@/domain/birthday-source';
import {TodayContextPanel} from '@/components/HouseTodayPanels';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
const date='2026-11-03',start=Date.parse(date+'T18:00:00Z'),property='8335835769864192';
const f=vi.hoisted(()=>({docs:new Map<string,any>()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(s:string)=>structuredClone(f.docs.get(s)??null),saveSharedDocument:async(s:string,state:any,revision:number)=>{if((f.docs.get(s)?.revision??0)!==revision)return{ok:false};const document={state:structuredClone(state),revision:revision+1};f.docs.set(s,document);return{ok:true,document}}}));
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(start);vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-only');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);f.docs.clear()});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks()});
async function settle<T>(p:Promise<T>){let done=false,value:T|undefined,error:unknown;p.then(v=>{value=v;done=true},e=>{error=e;done=true});for(let i=0;i<2500&&!done;i++)await vi.advanceTimersByTimeAsync(100);if(!done)throw Error('Fixture deadline exceeded');if(error)throw error;return value!;}
it('preserves positive evidence across a forty-minute sequence without resurrecting withdrawals or departures',async()=>{
 let cycle=0;const calls:string[]=[],measurements:unknown[]=[];
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{const u=new URL(input),endpoint=u.pathname.split('/').at(-1)!;calls.push(endpoint+':'+(u.searchParams.get('guestID')??''));
  if(endpoint==='getGuest'){const id=u.searchParams.get('guestID');return [1,2,3].includes(cycle)||cycle===5&&id==='B'?Response.json({success:false},{status:503}):Response.json({success:true,data:{guestID:id,birthDate:id==='A'&&[0,4].includes(cycle)?'1990-11-03':null}});}
  if(endpoint==='getReservation')return Response.json({success:true,data:{reservationID:'R',guests:[]}});
  if(endpoint==='getReservations')return Response.json({success:true,data:u.searchParams.has('checkInFrom')||cycle>=7?[]:[{reservationID:'R',numberOfGuests:2,status:'checked_in',startDate:'2026-11-01',endDate:'2026-11-10',guests:['A','B'].map(guestID=>({guestID,guestFirstName:guestID,status:'checked_in'}))}]});throw Error('Unexpected fixture endpoint');
 }));
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{withLiveSourceRefresh}=await import('@/server/live-source-policy'),{getCloudbedsDobSnapshot,readCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot'),{canonicalBirthdayProjection}=await import('@/server/overview-retained-guests');
 let original:string|null=null;
 for(cycle=0;cycle<=8;cycle++){vi.setSystemTime(start+cycle*300000);const begin=Date.now(),before=calls.length;
  const saved=await settle(withLiveSourceRefresh(property,'CLOUDBEDS',()=>withCloudbedsRequestBudget(()=>getCloudbedsDobSnapshot({date,horizonEnd:'2026-11-09',fallbackGuests:[],expectedGuests:cycle>=7?0:2},false,{requireRefreshOutcome:true}))));
  const a=assessBirthdaySource(canonicalBirthdayProjection(saved),date,Date.now());
  if(cycle===0||cycle===4){expect(a.counts.today).toBe(1);original=a.asOf;}
  else if([1,2,3].includes(cycle)){expect(a.phase).toBe(cycle===1?'LAST_CONFIRMED':'EXPIRED');expect(a.counts.today).toBeNull();expect(a.lastConfirmed?.today).toBe(1);expect(a.asOf).toBe(original);}
  else if(cycle===5){expect(a.counts.today).toBeNull();expect(a.lastConfirmed).toBeNull();expect(saved.todayCheck?.birthdays).toEqual([]);}
  else {expect(a.counts.today).toBe(0);expect(a.message).toContain('No confirmed birthdays today.');expect(saved.todayCheck?.birthdays).toEqual([]);}
  const profiles=calls.slice(before).filter(c=>c.startsWith('getGuest:'));expect(profiles.length).toBe(new Set(profiles).size);const count=calls.length;expect(await readCloudbedsDobSnapshot(date)).toEqual(saved);await getCloudbedsDobSnapshot({date,horizonEnd:'2026-11-09',fallbackGuests:[],expectedGuests:cycle>=7?0:2});expect(calls).toHaveLength(count);
  measurements.push({minute:cycle*5,elapsedMs:Date.now()-begin,requests:calls.length-before,phase:a.phase,currentCount:a.counts.today,lastConfirmed:a.lastConfirmed?.today??null,confirmation:a.asOf,refreshSucceeded:saved.refreshSucceeded});
 }
 if(process.env.COORDINATION_EVIDENCE_DIR)writeFileSync(join(process.env.COORDINATION_EVIDENCE_DIR,'forty-minute-birthday-sequence.json'),JSON.stringify({environment:'SYNTHETIC ONLY; no live calls',measurements},null,2));
});
it('revalidates new, corrected and explicitly removed DOBs across five-minute cycles without waiting for future enrichment or renewing failed evidence',async()=>{
 let cycle=0;const calls:string[]=[];
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{
  const u=new URL(input);expect(u.hostname).toBe('api.cloudbeds.com');const endpoint=u.pathname.split('/').at(-1)!;calls.push(endpoint+':'+(u.searchParams.get('guestID')??''));
  if(endpoint==='getGuest')return cycle===4?Response.json({success:false},{status:503}):Response.json({success:true,data:{guestID:u.searchParams.get('guestID'),...(u.searchParams.get('guestID')==='future'?{}:{birthDate:u.searchParams.get('guestID')==='A'?(cycle===1?'1990-11-03':cycle===2?'1990-11-04':null):null})}});
  if(endpoint==='getReservation')return Response.json({success:true,data:{reservationID:u.searchParams.get('reservationID'),guests:[]}});
  if(endpoint!=='getReservations')throw Error('Unexpected endpoint');
  const rows=u.searchParams.has('checkInFrom')?[{reservationID:'F',numberOfGuests:1,status:'confirmed',startDate:'2026-11-05',endDate:'2026-11-10',guests:[{guestID:'future',guestFirstName:'Future'}]}]:[{reservationID:'R',numberOfGuests:2,status:'checked_in',startDate:'2026-11-01',endDate:'2026-11-10',guests:['A','B'].map(id=>({guestID:id,guestFirstName:id,status:'checked_in'}))}];
  return Response.json({success:true,data:rows});
 }));
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{withLiveSourceRefresh}=await import('@/server/live-source-policy');
 const {getCloudbedsDobSnapshot,readCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');
 const {canonicalBirthdayProjection}=await import('@/server/overview-retained-guests');
 let priorAt:string|null=null;
 for(cycle=0;cycle<=4;cycle++){
  vi.setSystemTime(start+cycle*300000);const before=calls.length;
  const result=await settle(withLiveSourceRefresh(property,'CLOUDBEDS',()=>withCloudbedsRequestBudget(()=>getCloudbedsDobSnapshot({date,horizonEnd:'2026-11-09',fallbackGuests:[],expectedGuests:2},false,{requireRefreshOutcome:true}))));
  const assessment=assessBirthdaySource(canonicalBirthdayProjection(result),date,Date.now());
  if(cycle<4){expect(result.todayCheck?.status,JSON.stringify({cycle,roster:result.roster,today:result.todayCheck})).toBe('COMPLETE');expect(result.todayCheck?.partialCoverage).toBe(true);expect(assessment.counts.today).toBe(cycle===1?1:0);expect(assessment.phase).toBe('CURRENT');expect(result.birthdays.quality.status).toBe('PARTIAL');expect(assessment.counts.upcoming).toBeNull();expect(assessment.message).toContain('Partial DOB coverage');if(cycle!==1){expect(birthdayCountsLabel(assessment.counts)).toBe(cycle===2?'1 birthday tomorrow':'No birthday alert');expect(assessment.message).toContain('No confirmed birthdays today.');}expect(assessment.message).not.toContain('No confirmed birthdays during stay in the next 7 days');expect(result.todayCheck!.confirmedAt).not.toBe(priorAt);priorAt=result.todayCheck!.confirmedAt;}
  else {expect(result.refreshSucceeded).toBe(false);expect(result.todayCheck?.status).toBe('FAILED');expect(result.todayCheck?.confirmedAt).toBe(priorAt);expect(assessment.counts.today).toBeNull();expect(assessment.message).toContain('failed');vi.setSystemTime(Date.parse(priorAt!)+600001);expect(assessBirthdaySource(canonicalBirthdayProjection(result),date,Date.now()).phase).toBe('EXPIRED');}
  const batch=calls.slice(before).filter(c=>c.startsWith('getGuest:'));expect(batch.filter(c=>c==='getGuest:A')).toHaveLength(1);expect(batch.filter(c=>c==='getGuest:B')).toHaveLength(1);
  const count=calls.length;expect(await readCloudbedsDobSnapshot(date)).toEqual(result);expect(await getCloudbedsDobSnapshot({date,horizonEnd:"2026-11-09",fallbackGuests:[],expectedGuests:2})).toEqual(result);expect(calls).toHaveLength(count);
 }
});

it.each(['COMPLETE','INCOMPLETE','FAILED'] as const)('shares truthful %s copy across House, Staff and Front Desk',status=>{
 const at=new Date(start).toISOString(),source={date,birthdays:[],upcomingBirthdays:[],dobSync:{lastConfirmedAt:at,todayCheck:{date,lastAttemptAt:at,confirmedAt:at,status,partialCoverage:true},horizonConfirmedAt:at,quality:{birthdays:{status:'PARTIAL',populationComplete:true,unresolved:10}}}};
 const a=assessBirthdaySource(source,date,start),base={operatingDate:date,pms:null,pmsFailed:true,weather:null,weatherFailed:true,guestIntel:null,guestIntelFailed:false,workQueue:null,workQueueAttempted:false,workState:{},blockedUnitIDs:new Set<string>(),compactBirthday:true};
 for(const mode of ['frontdesk','house','staff']){
  const html=renderToStaticMarkup(<TodayContextPanel {...base} {...(mode==='frontdesk'?{birthdayAssessment:a}:{canonicalEvidence:true,evidence:{turnovers:null,awaitingVerification:null,birthdays:a.counts.today,birthdayEvidence:{state:a.phase==='EXPIRED'?'UNAVAILABLE':a.phase,asOf:a.asOf,detail:a.message}}})}/>);
  if(status==='COMPLETE'){expect(html).toContain('No birthday alert');expect(html).toContain('No confirmed birthdays today.');expect(html).toContain('Partial DOB coverage');expect(html).not.toContain('Birthday data unavailable');}
  else {expect(html).toContain(status==='FAILED'?'Birthday check failed':'Birthday check incomplete');expect(html).not.toContain('No confirmed birthdays today.');}
 }
});
it('permits seven-day empty wording only with complete, unexpired horizon evidence',()=>{
 const at=new Date(start).toISOString(),source={date,birthdays:[],upcomingBirthdays:[],dobSync:{todayCheck:{date,lastAttemptAt:at,confirmedAt:at,status:'COMPLETE' as const,partialCoverage:true},horizonConfirmedAt:at,quality:{birthdays:{status:'COMPLETE',populationComplete:true,unresolved:0}}}};
 expect(assessBirthdaySource(source,date,start).message).toContain('No confirmed birthdays during stay in the next 7 days');
 source.dobSync.horizonConfirmedAt=new Date(start-600001).toISOString();expect(assessBirthdaySource(source,date,start).message).not.toContain('No confirmed birthdays during stay in the next 7 days');
});
it('keeps confirmed positive alerts during an incomplete check without inventing a complete count',()=>{
 const at=new Date(start).toISOString(),source={date,birthdays:[{guestID:'synthetic',birthdayDate:date,birthdayInDays:0}],upcomingBirthdays:[],dobSync:{todayCheck:{date,lastAttemptAt:at,confirmedAt:at,status:'INCOMPLETE' as const,partialCoverage:true}}};
 expect(assessBirthdaySource(source,date,start)).toMatchObject({phase:'INCOMPLETE',counts:{today:1,upcoming:null}});
 source.birthdays=[];expect(assessBirthdaySource(source,date,start).counts.today).toBeNull();
});
it.each([false,true])('checks arrival birthdays independently of future enrichment and retains real arrival failure (failed=%s)',async failed=>{
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{
  const u=new URL(input),endpoint=u.pathname.split('/').at(-1);
  if(endpoint==='getReservations')return Response.json({success:true,data:u.searchParams.has('checkInFrom')?[{reservationID:'ARRIVAL',numberOfGuests:1,status:'confirmed',startDate:date,endDate:'2026-11-07',guests:[{guestID:'arrival',guestFirstName:'Synthetic Arrival'}]},{reservationID:'FUTURE',numberOfGuests:1,status:'confirmed',startDate:'2026-11-06',endDate:'2026-11-07',guests:[{guestID:'future',guestFirstName:'Synthetic Future'}]}]:[]});
  if(endpoint==='getGuest')return failed&&u.searchParams.get('guestID')==='arrival'?Response.json({success:false},{status:503}):Response.json({success:true,data:{guestID:u.searchParams.get('guestID'),...(u.searchParams.get('guestID')==='arrival'?{birthDate:'1990-11-03'}:{})}});
  if(endpoint==='getReservation')return Response.json({success:true,data:{reservationID:u.searchParams.get('reservationID'),guests:[]}});
  throw Error('Unexpected fixture request');
 }));
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{withLiveSourceRefresh}=await import('@/server/live-source-policy'),{getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot'),{canonicalBirthdayProjection}=await import('@/server/overview-retained-guests');
 const saved=await settle(withLiveSourceRefresh(property,'CLOUDBEDS',()=>withCloudbedsRequestBudget(()=>getCloudbedsDobSnapshot({date,horizonEnd:'2026-11-09',fallbackGuests:[],expectedGuests:0},false,{requireRefreshOutcome:true}))));
 if(failed){expect(saved.todayCheck?.status).toBe('FAILED');expect(saved.refreshSucceeded).toBe(false);expect(assessBirthdaySource(canonicalBirthdayProjection(saved),date,Date.now()).counts.today).toBeNull();}
 else {expect(saved.todayCheck?.status).toBe('COMPLETE');expect(saved.todayCheck?.birthdays.map(g=>g.guestID)).toEqual(['arrival']);expect(saved.birthdays.quality.status).toBe('PARTIAL');expect(assessBirthdaySource(canonicalBirthdayProjection(saved),date,Date.now()).counts).toMatchObject({today:1,upcoming:null});}
});
