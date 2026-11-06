import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {assessBirthdaySource} from '@/domain/birthday-source';
import {birthdayView} from '@/domain/front-desk-birthdays';
import {TodayContextPanel} from '@/components/HouseTodayPanels';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),horizon:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(s:string)=>structuredClone(f.docs.get(s)??null),saveSharedDocument:async(s:string,state:any,revision:number)=>{const document={state:structuredClone(state),revision:revision+1};f.docs.set(s,document);return{ok:true,document};}}));
vi.mock('@/server/live-source-policy',()=>({liveSourceRefreshAllowed:()=>true}));
vi.mock('@/server/cloudbeds-birthday-horizon',()=>({getCloudbedsBirthdayHorizon:f.horizon}));
const date='2026-11-06',at=date+'T20:43:26.781Z',now=Date.parse(at),property='8335835769864192';
const diagnostics={candidates:0,profileLookups:0,profileSuccesses:0,datesFound:0,lookupFailures:0,sourceObserved:true,unresolved:0,complete:true};
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(now);vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-membership-only');f.docs.clear();f.horizon.mockReset().mockResolvedValue({guests:[],upcomingBirthdays:[],evidence:{},observedAt:{},diagnostics,populationComplete:false});});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals();});
async function settle<T>(promise:Promise<T>){let done=false,value:T|undefined,error:unknown;promise.then(v=>{value=v;done=true},e=>{error=e;done=true});for(let i=0;i<1000&&!done;i++)await vi.advanceTimersByTimeAsync(250);if(!done)throw Error('Fixture exceeded producer budget');if(error)throw error;return value!;}
async function run(member:any){
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{getCloudbedsDobSnapshot,readCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot'),{canonicalBirthdayProjection}=await import('@/server/overview-retained-guests');
 const saved=await settle(withCloudbedsRequestBudget(()=>getCloudbedsDobSnapshot({date,horizonEnd:'2026-11-10',expectedGuests:2,fallbackGuests:[],membership:member},false,{requireRefreshOutcome:true})));
 const before=vi.mocked(fetch).mock.calls.length;expect(await readCloudbedsDobSnapshot(date)).toEqual(saved);expect(vi.mocked(fetch).mock.calls).toHaveLength(before);return{saved,projection:canonicalBirthdayProjection(saved)};
}
function renderViews(projection:any,failed=false){const a=assessBirthdaySource(projection,date,Date.now(),failed),v=birthdayView(projection,date,Date.now(),failed?'FAILED':'SUCCESS'),rows=(v.value??v.lastConfirmed)?.upcomingBirthdays??[],names=rows.filter((g:any)=>g.birthdayInDays===0).map((g:any)=>g.guestName),tomorrow=rows.filter((g:any)=>g.birthdayInDays===1).map((g:any)=>g.guestName),base={operatingDate:date,birthdayCalendarDate:date,pms:null,pmsFailed:false,weather:null,weatherFailed:false,guestIntel:null,guestIntelFailed:failed,workQueue:null,workQueueAttempted:false,workState:{},blockedUnitIDs:new Set<string>(),compactBirthday:true};
 return{a,html:['frontdesk','house','staff'].map(mode=>renderToStaticMarkup(<TodayContextPanel {...base} {...(mode==='frontdesk'?{birthdayAssessment:a,birthdayNames:names,birthdayTomorrowNames:tomorrow,birthdayNamesRetained:!!v.lastConfirmed}:{canonicalEvidence:true,evidence:{turnovers:null,awaitingVerification:null,birthdays:a.counts.today,birthdaysTomorrow:a.counts.tomorrow,birthdayNames:a.phase==='CURRENT'?names:undefined,birthdayTomorrowNames:tomorrow,birthdayLastConfirmedNames:a.lastConfirmed?names:undefined,birthdayLastConfirmed:v.lastConfirmed?a.lastConfirmed??undefined:undefined,birthdayEvidence:{state:a.phase==='EXPIRED'?'LAST_CONFIRMED':a.phase,asOf:a.asOf,detail:a.message}}})}/>))};
}
type Options={bulkStatus?:string;birthday?:string|null;detail?:(row:any)=>any;fail?:boolean;omitDob?:boolean;extra?:boolean};
function fixture(options:Options={}){
 const target={guestID:'target',guestName:'Synthetic target',...(options.bulkStatus?{guestStatus:options.bulkStatus}:{})};
 const rows=[{reservationID:'R',propertyID:property,status:'checked_in',startDate:'2026-11-04',endDate:'2026-11-10',numberOfGuests:1,guestList:{target}},{reservationID:'S',propertyID:property,status:'checked_in',startDate:'2026-11-04',endDate:'2026-11-10',numberOfGuests:1,guestList:{other:{guestID:'other',guestName:'Synthetic other',guestStatus:'checked_in'}}}];
 const member=()=>({property:{id:property},date,asOf:new Date().toISOString(),inHouse:rows.map(r=>({reservationID:r.reservationID,status:r.status,checkIn:r.startDate,checkOut:r.endDate,guestCount:1,guestCountEstimated:false}))});
 const detail=()=>({success:true,data:{...rows[0],guestList:{target:{guestID:'target',guestName:'Synthetic target',guestStatus:'in_house',...(options.extra?{birthDate:options.birthday??'1990-11-06'}:{})}}}});
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{const url=new URL(String(input));if(url.pathname.endsWith('getReservations'))return Response.json({success:true,data:rows});if(url.pathname.endsWith('getGuest'))return Response.json({success:true,data:{guestID:url.searchParams.get('guestID'),...(url.searchParams.get('guestID')!=='target'?{birthDate:'1990-02-01'}:options.omitDob?{}:{birthDate:options.birthday===undefined?'1990-11-06':options.birthday})}});if(url.pathname.endsWith('getReservation')){if(options.fail)return Response.json({success:false},{status:503});return Response.json(options.detail?options.detail(detail()):detail());}throw Error('Unexpected synthetic endpoint');}));return{member,rows,options};
}
const detailCalls=()=>vi.mocked(fetch).mock.calls.filter(([input])=>new URL(String(input)).pathname.endsWith('getReservation'));
it('already accepts bulk guestStatus in_house without adding a detail request',async()=>{
 const {saved,projection}=await run(fixture({bulkStatus:'in_house'}).member());expect(saved.todayCheck?.birthdays.map(g=>g.guestID)).toEqual(['target']);for(const h of renderViews(projection).html)expect(h).toContain('Synthetic target');expect(detailCalls()).toHaveLength(0);
});
it.each(['1990-11-06','1990-11-07'])('repairs complete-count bulk omission for Today/Tomorrow %s, persists and reads the synthetic name in all three views',async birthday=>{
 const {saved,projection}=await run(fixture({birthday}).member());expect(saved.roster.guests.find(g=>g.guestID==='target')?.status).toBe('in_house');expect(saved.todayCheck?.upcomingBirthdays?.map(g=>g.guestID)).toEqual(['target']);const {a,html}=renderViews(projection);expect(birthday.endsWith('06')?a.counts.today:a.counts.tomorrow).toBe(1);for(const h of html)expect(h).toContain('Synthetic target');expect(detailCalls()).toHaveLength(1);
});
it('reuses a detail already obtained by DOB enrichment instead of requesting it twice',async()=>{
 const {projection}=await run(fixture({omitDob:true,extra:true}).member());expect(renderViews(projection).a.counts.today).toBe(1);expect(detailCalls()).toHaveLength(1);
});
it.each(['checked_out','not_checked_in','cancelled','no_show'])('preserves explicit bulk %s even if the existing headcount repair reads detail',async bulkStatus=>{
 const {projection}=await run(fixture({bulkStatus}).member());expect(projection.birthdays).toEqual([]);for(const h of renderViews(projection).html)expect(h).not.toContain('Synthetic target');expect(detailCalls()).toHaveLength(bulkStatus==='checked_out'?1:0);
});
it.each(['checked_out','not_checked_in','cancelled','no_show'])('honors detail %s, excludes a prior positive and preserves it as inactive history',async state=>{
 const stateful=fixture();await run(stateful.member());vi.setSystemTime(now+300000);stateful.options.detail=(value:any)=>{value.data.guestList.target.guestStatus=state;return value};const {saved,projection}=await run(stateful.member());expect(saved.todayCheck?.birthdays).toEqual([]);expect(saved.roster.departedGuestKeys).toContain('g:target');expect(Object.values(saved.roster.inactiveEvidence??{}).some((v:any)=>v.guest.guestID==='target')).toBe(true);for(const h of renderViews(projection).html)expect(h).not.toContain('Synthetic target');
});
it.each(['missing-guest','wrong-reservation','wrong-property','conflicting-status','unknown-status','parent-only','duplicate-conflict'])('keeps %s evidence unknown, not a fabricated zero',async change=>{
 const {projection}=await run(fixture({detail:value=>{const d=value.data;if(change==='missing-guest')d.guestList={};if(change==='wrong-reservation')d.reservationID='different';if(change==='wrong-property')d.propertyID='other';if(change==='conflicting-status')d.guestList.target.status='checked_out';if(change==='unknown-status')d.guestList.target.guestStatus='unknown';if(change==='parent-only')delete d.guestList.target.guestStatus;if(change==='duplicate-conflict')d.guests=[{...d.guestList.target,guestStatus:'checked_out'}];return value}}).member());expect(renderViews(projection).a.counts.today).toBeNull();expect(projection.birthdays).toEqual([]);for(const h of renderViews(projection).html)expect(h).not.toContain('No birthday alert');expect(detailCalls()).toHaveLength(1);
});
it('keeps a failed lookup unknown without retrying a failed cached detail for another consumer',async()=>{
 const {projection}=await run(fixture({fail:true}).member());expect(renderViews(projection).a.counts.today).toBeNull();expect(detailCalls()).toHaveLength(1);
});
it.each([null,'1990-11-08'])('does not request detail for removed/missing DOB or a later birthday %s',async birthday=>{
 const {projection}=await run(fixture({birthday}).member());expect(projection.birthdays).toEqual([]);expect(detailCalls()).toHaveLength(0);
});
it('honors explicit DOB removal on the next five-minute run without resurrecting a detail DOB',async()=>{
 const stateful=fixture({extra:true});await run(stateful.member());vi.setSystemTime(now+300000);stateful.options.birthday=null;const {saved,projection}=await run(stateful.member());expect(saved.roster.evidence?.['g:target']).toBe('DOB_ABSENT_CONFIRMED');expect(projection.birthdays).toEqual([]);expect(detailCalls()).toHaveLength(1);
});
it('survives saved-only refresh, retains original times on failure and expires at ten minutes',async()=>{
 const first=await run(fixture().member()),confirmed=first.saved.todayCheck!.confirmedAt!,calls=vi.mocked(fetch).mock.calls.length;
 const {readCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');expect(await readCloudbedsDobSnapshot(date)).toEqual(first.saved);for(const h of renderViews(first.projection).html)expect(h).toContain('Synthetic target');expect(vi.mocked(fetch).mock.calls).toHaveLength(calls);
 vi.setSystemTime(Date.parse(confirmed)+300000);expect(renderViews(first.projection,true).a).toMatchObject({phase:'LAST_CONFIRMED',asOf:confirmed,lastConfirmed:{today:1}});vi.setSystemTime(Date.parse(confirmed)+600001);expect(renderViews(first.projection).a).toMatchObject({phase:'EXPIRED',asOf:confirmed,counts:{today:null}});
});
it('reconfirms only on the next scheduled interval',async()=>{
 const stateful=fixture(),first=await run(stateful.member());vi.setSystemTime(now+300000);const second=await run(stateful.member());expect(Date.parse(second.saved.todayCheck!.confirmedAt!)).toBeGreaterThan(Date.parse(first.saved.todayCheck!.confirmedAt!));expect(detailCalls()).toHaveLength(2);
});
