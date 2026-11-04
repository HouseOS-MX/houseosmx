import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {assessBirthdaySource} from '@/domain/birthday-source';
import {birthdayView} from '@/domain/front-desk-birthdays';
import {TodayContextPanel} from '@/components/HouseTodayPanels';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),roster:vi.fn(),horizon:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(s:string)=>structuredClone(f.docs.get(s)??null),saveSharedDocument:async(s:string,state:any,revision:number)=>{const document={state:structuredClone(state),revision:revision+1};f.docs.set(s,document);return{ok:true,document};}}));
vi.mock('@/server/live-source-policy',()=>({liveSourceRefreshAllowed:()=>true}));
vi.mock('@/server/cloudbeds-inhouse-guest-roster',()=>({getCloudbedsInHouseGuestRoster:f.roster}));
vi.mock('@/server/cloudbeds-birthday-horizon',()=>({getCloudbedsBirthdayHorizon:f.horizon}));
const date='2026-11-04',at=date+'T06:05:00.000Z',now=Date.parse(at),property='8335835769864192';
const guest=(id:string,dob:string|null)=>({reservationID:'R',guestID:id,guestName:'Synthetic '+id,birthDate:dob,status:'checked_in',checkIn:'2026-11-02',checkOut:'2026-11-10',birthdayDate:null,birthdayInDays:null,birthdayToday:false});
const membership=()=>({property:{id:property},date,asOf:new Date().toISOString(),inHouse:[{reservationID:'R',status:'checked_in',guestCount:5,guestCountEstimated:false,checkIn:'2026-11-02',checkOut:'2026-11-10'},{reservationID:'boundary',status:'checked_in',guestCount:1,guestCountEstimated:false,checkIn:'2026-11-02',checkOut:'2026-11-09'}]}) as any;
const diagnostics={candidates:0,profileLookups:0,profileSuccesses:0,datesFound:0,lookupFailures:0,sourceObserved:true,unresolved:0,complete:true};
function source(positive=true){const guests=[guest('today',positive?'1990-11-04':'1990-02-01'),guest('tomorrow',positive?'1990-11-05':'1990-02-02'),guest('missing',null),{...guest('uncertain','1990-11-04'),reservationID:'old',checkOut:'2025-12-01'},{...guest('boundary','1990-11-04'),reservationID:'boundary',checkOut:'2026-11-03'}];return{guests,evidence:Object.fromEntries(guests.map(g=>['g:'+g.guestID,g.birthDate?'DOB_PRESENT':'DOB_ABSENT_CONFIRMED'])),observedAt:Object.fromEntries(guests.map(g=>['g:'+g.guestID,at])),populationComplete:false,verifiedMembershipGuestKeys:guests.filter(g=>g.guestID!=='uncertain').map(g=>JSON.stringify([g.reservationID,'g:'+g.guestID])),departedGuestKeys:[] as string[],diagnostics:{dob:diagnostics}};}
beforeEach(()=>{vi.resetModules();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);f.docs.clear();f.roster.mockReset().mockResolvedValue(source());f.horizon.mockReset().mockResolvedValue({guests:[],upcomingBirthdays:[],evidence:{},observedAt:{},diagnostics,populationComplete:false});vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Provider calls forbidden in this saved-evidence fixture')}));});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals();});
async function run(member=membership()){
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{getCloudbedsDobSnapshot,readCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot'),{canonicalBirthdayProjection}=await import('@/server/overview-retained-guests');
 const saved=await withCloudbedsRequestBudget(()=>getCloudbedsDobSnapshot({date,horizonEnd:'2026-11-10',expectedGuests:6,fallbackGuests:[],membership:member},false,{requireRefreshOutcome:true}));
 expect(await readCloudbedsDobSnapshot(date)).toEqual(saved);expect(fetch).not.toHaveBeenCalled();return{saved,projection:canonicalBirthdayProjection(saved)};
}
function renderViews(projection:any,failed=false){const a=assessBirthdaySource(projection,date,Date.now(),failed),v=birthdayView(projection,date,Date.now(),failed?'FAILED':'SUCCESS'),rows=(v.value??v.lastConfirmed)?.upcomingBirthdays??[],names=rows.filter((g:any)=>g.birthdayInDays===0).map((g:any)=>g.guestName),tomorrow=rows.filter((g:any)=>g.birthdayInDays===1).map((g:any)=>g.guestName),base={operatingDate:'2026-11-03',birthdayCalendarDate:date,pms:null,pmsFailed:false,weather:null,weatherFailed:false,guestIntel:null,guestIntelFailed:failed,workQueue:null,workQueueAttempted:false,workState:{},blockedUnitIDs:new Set<string>(),compactBirthday:true};
 return{a,html:['frontdesk','house','staff'].map(mode=>renderToStaticMarkup(<TodayContextPanel {...base} {...(mode==='frontdesk'?{birthdayAssessment:a,birthdayNames:names,birthdayTomorrowNames:tomorrow,birthdayNamesRetained:!!v.lastConfirmed}:{canonicalEvidence:true,evidence:{turnovers:null,awaitingVerification:null,birthdays:a.counts.today,birthdaysTomorrow:a.counts.tomorrow,birthdayNames:a.phase==='CURRENT'?names:undefined,birthdayTomorrowNames:tomorrow,birthdayLastConfirmedNames:a.lastConfirmed?names:undefined,birthdayLastConfirmed:v.lastConfirmed?a.lastConfirmed??undefined:undefined,birthdayEvidence:{state:a.phase==='EXPIRED'?'LAST_CONFIRMED':a.phase,asOf:a.asOf,detail:a.message}}})}/>))};
}
it('checks the available subset on the CDMX calendar day and shows Today/Tomorrow names in all three views',async()=>{
 const {saved,projection}=await run();expect(saved.roster.quality.populationComplete).toBe(false);expect(saved.todayCheck).toMatchObject({scope:'VERIFIED_CURRENT_GUESTS',status:'COMPLETE',partialCoverage:true,confirmedAt:at});
 const {a,html}=renderViews(projection);expect(a).toMatchObject({phase:'CURRENT',counts:{today:1,tomorrow:1,upcoming:null}});
 for(const h of html){expect(h).toContain('Synthetic today');expect(h).toContain('Today');expect(h).toContain('Synthetic tomorrow');expect(h).toContain('Tomorrow');expect(h).toContain('Partial DOB coverage');expect(h).not.toContain('Synthetic uncertain');expect(h).not.toContain('Synthetic boundary');}
});
it.each([false,true])('reports qualified empty results without treating missing identities or DOBs as source failure (all missing=%s)',async allMissing=>{
 const s=source(false);if(allMissing){s.guests.forEach(g=>g.birthDate=null);s.evidence=Object.fromEntries(s.guests.map(g=>['g:'+g.guestID,'DOB_ABSENT_CONFIRMED']));}f.roster.mockResolvedValue(s);const {projection}=await run();const {a,html}=renderViews(projection);expect(a).toMatchObject({phase:'CURRENT',counts:{today:0,tomorrow:0,upcoming:null}});
 for(const h of html){expect(h).toContain('No birthday alert');expect(h).toContain('No confirmed birthdays today.');expect(h).toContain('Partial DOB coverage');expect(h).not.toContain('Birthday data unavailable');expect(h).not.toContain('No confirmed birthdays during stay in the next 7 days');}
});
it('never renews a reused observation timestamp and rejects it at the original ten-minute expiry',async()=>{
 await run();vi.setSystemTime(now+300000);const reused=await run();expect(reused.saved.todayCheck?.confirmedAt).toBe(at);vi.setSystemTime(now+600001);const expired=await run();expect(expired.saved.todayCheck?.confirmedAt).toBe(at);expect(renderViews(expired.projection).a.phase).toBe('EXPIRED');
});
it('keeps a genuinely unchecked subset incomplete instead of inventing empty confirmation',async()=>{
 const s=source(false);s.evidence=Object.fromEntries(s.guests.map(g=>['g:'+g.guestID,'UNCONFIRMED']));s.observedAt={};f.roster.mockResolvedValue(s);const {projection}=await run();const {a,html}=renderViews(projection);expect(a.counts.today).toBeNull();for(const h of html)expect(h).not.toContain('No confirmed birthdays today.');
});
it('does not treat inherited status or explicit status from another reservation as verified membership',async()=>{
 const s=source();s.verifiedMembershipGuestKeys=[JSON.stringify(['another-reservation','g:today'])];f.roster.mockResolvedValue(s);const {projection}=await run();expect(renderViews(projection).a.counts.today).toBeNull();expect(projection.birthdays).toEqual([]);
});
it('does not promote a retained DOB to a current alert when a successful refresh leaves individual membership uncertain',async()=>{
 await run();vi.setSystemTime(now+300000);const s=source();s.verifiedMembershipGuestKeys=s.verifiedMembershipGuestKeys.filter(k=>k!==JSON.stringify(['R','g:today']));s.evidence['g:today']='UNCONFIRMED';delete s.observedAt['g:today'];f.roster.mockResolvedValue(s);const {projection}=await run();expect(projection.birthdays).toEqual([]);for(const h of renderViews(projection).html)expect(h).not.toContain('Synthetic today');
});
it.each(['screen','producer'] as const)('retains original positive times after %s failure and expires without renewed confirmation',async path=>{
 const first=await run();vi.setSystemTime(now+300000);let projection=first.projection;
 if(path==='producer'){f.roster.mockRejectedValueOnce(Error('Synthetic failure'));projection=(await run()).projection;}
 const {a,html}=renderViews(projection,path==='screen');expect(a).toMatchObject({phase:'LAST_CONFIRMED',asOf:at,counts:{today:null},lastConfirmed:{today:1,tomorrow:1}});
 for(const h of html){expect(h).toContain('LAST CONFIRMED');expect(h).toContain('Synthetic today');expect(h).toContain('Synthetic tomorrow');expect(h).toContain('unknown');expect(h).not.toContain('No birthday alert');}
 vi.setSystemTime(now+600001);const expired=renderViews(projection,path==='screen');expect(expired.a.phase).toBe('EXPIRED');expect(expired.a.asOf).toBe(at);for(const h of expired.html){expect(h).not.toContain('No birthday alert');expect(h).toContain('data-birthday-coverage');}
});
it('keeps failed empty evidence unknown, and honors explicit DOB withdrawal on the next five-minute check',async()=>{
 f.roster.mockRejectedValueOnce(Error('Synthetic failure'));const failed=await run();expect(renderViews(failed.projection).a.counts.today).toBeNull();
 vi.setSystemTime(now+300000);await run();vi.setSystemTime(now+600000);const s=source(false);s.guests.forEach(g=>g.birthDate=null);s.evidence=Object.fromEntries(s.guests.map(g=>['g:'+g.guestID,'DOB_ABSENT_CONFIRMED']));s.observedAt=Object.fromEntries(s.guests.map(g=>['g:'+g.guestID,new Date().toISOString()]));f.roster.mockResolvedValue(s);
 const withdrawn=await run();const {a,html}=renderViews(withdrawn.projection);expect(a.counts.today).toBe(0);for(const h of html){expect(h).toContain('No birthday alert');expect(h).not.toContain('Synthetic today');expect(h).not.toContain('Synthetic tomorrow');}
});
it.each(['property','date','expired'] as const)('does not confirm guests from %s-mismatched membership evidence',async change=>{
 const m=membership();if(change==='property')m.property.id='different';if(change==='date')m.date='2026-11-03';if(change==='expired')m.asOf=new Date(now-600001).toISOString();const {projection}=await run(m);expect(renderViews(projection).a.counts.today).toBeNull();expect(projection.birthdays).toEqual([]);
});
it('keeps explicit departure stronger than a prior positive and separates future-source failure from current evidence',async()=>{
 await run();vi.setSystemTime(now+300000);const s=source(false);s.guests=s.guests.filter(g=>g.guestID!=='today');s.departedGuestKeys=['g:today'];s.observedAt=Object.fromEntries(s.guests.map(g=>['g:'+g.guestID,new Date().toISOString()]));f.roster.mockResolvedValue(s);f.horizon.mockRejectedValueOnce(Error('Synthetic future check failure'));
 const {saved,projection}=await run();expect(saved.refreshSucceeded).toBe(false);expect(saved.todayCheck?.status).toBe('COMPLETE');expect(renderViews(projection).a.counts.today).toBe(0);for(const h of renderViews(projection).html)expect(h).not.toContain('Synthetic today');
});
