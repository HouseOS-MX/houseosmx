import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {assessBirthdaySource} from '@/domain/birthday-source';
import {bookedBirthdayRows} from '@/domain/booked-birthdays';
import {TodayContextPanel} from '@/components/HouseTodayPanels';
import {BookedStayBirthdays} from '@/components/BookedStayBirthdays';
import {birthdayView} from '@/domain/front-desk-birthdays';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {StaffContext} from '@/domain/staff-overview';
const f=vi.hoisted(()=>({docs:new Map<string,any>()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(s:string)=>structuredClone(f.docs.get(s)??null),saveSharedDocument:async(s:string,state:any,revision:number)=>{const document={state:structuredClone(state),revision:revision+1};f.docs.set(s,document);return{ok:true,document};}}));
vi.mock('@/server/live-source-policy',()=>({liveSourceRefreshAllowed:()=>true}));
const date='2026-11-06',property='8335835769864192',now=Date.parse(date+'T18:00:00Z');
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(now);vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-only');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);f.docs.clear();});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals();});
async function settle<T>(p:Promise<T>){let done=false,value:T|undefined,error:unknown;p.then(v=>{value=v;done=true},e=>{error=e;done=true});for(let i=0;i<1000&&!done;i++)await vi.advanceTimersByTimeAsync(250);if(error)throw error;if(!done)throw Error('Fixture budget exceeded');return value!;}
function fixture(){
 const reservation=(id:string,start:string,status='confirmed',guestStatus='not_checked_in')=>({propertyID:property,reservationID:id,status,startDate:start,endDate:'2026-11-12',numberOfGuests:1,guestList:{[id]:{guestID:id,guestName:'Synthetic '+id,guestStatus}}});
 const current=[reservation('current','2026-11-04','checked_in','in_house')],future=[reservation('expected','2026-11-07'),reservation('arriving',date),reservation('cancelled',date,'cancelled'),reservation('no-show',date,'no_show'),reservation('departed','2026-11-04','checked_out','checked_out')];
 const opts={removed:false,failed:false,currentBirthday:false};
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{const u=new URL(String(input)),ep=u.pathname.split('/').at(-1);if(opts.failed)throw Error('Synthetic outage');if(ep==='getReservations')return Response.json({success:true,data:u.searchParams.has('checkInFrom')?future:current});if(ep==='getGuest'){const id=u.searchParams.get('guestID');return Response.json({success:true,data:{guestID:id,birthDate:opts.removed&&id==='expected'?null:id==='expected'?'1990-11-07':id==='current'&&!opts.currentBirthday?'1990-02-01':'1990-11-06'}});}if(ep==='getReservation')throw Error('No detail is needed for advance awareness');throw Error('Unexpected fixture endpoint');}));
 const membership=()=>({property:{id:property},date,asOf:new Date().toISOString(),inHouse:current.map(r=>({reservationID:r.reservationID,status:r.status,checkIn:r.startDate,checkOut:r.endDate,guestCount:1,guestCountEstimated:false})),arrivals:future.filter(r=>r.status==='confirmed'),departures:[]});
 return{current,future,opts,membership};
}
async function run(member:any,before?:()=>Promise<void>){const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{getCloudbedsDobSnapshot,readCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot'),{canonicalBirthdayProjection}=await import('@/server/overview-retained-guests');const snapshot=await settle(withCloudbedsRequestBudget(async()=>{await before?.();return getCloudbedsDobSnapshot({date,horizonEnd:'2026-11-12',expectedGuests:1,fallbackGuests:[],membership:member},false,{requireRefreshOutcome:true})}));const count=vi.mocked(fetch).mock.calls.length;expect(await readCloudbedsDobSnapshot(date)).toEqual(snapshot);expect(vi.mocked(fetch).mock.calls).toHaveLength(count);const projected=canonicalBirthdayProjection(snapshot);expect(projected.bookedBirthdays).toBeDefined();return{snapshot,projection:{...projected,bookedBirthdays:projected.bookedBirthdays!}};}
function html(projection:any,mode:'house'|'staff'|'frontdesk'){
 const a=assessBirthdaySource(projection,date,Date.now()),evidence:StaffContext={birthdayDate:date,turnovers:null,awaitingVerification:null,birthdays:a.counts.today,birthdaysTomorrow:a.counts.tomorrow,bookedBirthdays:projection.bookedBirthdays,birthdayEvidence:{state:a.phase==='EXPIRED'?'LAST_CONFIRMED':a.phase,asOf:a.asOf,detail:a.message}};
 return renderToStaticMarkup(<TodayContextPanel operatingDate={date} birthdayCalendarDate={date} pms={null} pmsFailed={false} weather={null} weatherFailed={false} guestIntel={null} guestIntelFailed={false} workQueue={null} workQueueAttempted={false} workState={{}} blockedUnitIDs={new Set()} compactBirthday {...(mode==='frontdesk'?{birthdayAssessment:a,bookedBirthdays:projection.bookedBirthdays}:{canonicalEvidence:true,evidence})}/>);
}
it('keeps birthdays on earlier overlapping bookings after midnight without counting arrivals as checked in',async()=>{
 const f=fixture(),original=vi.mocked(fetch).getMockImplementation()!;
 f.opts.currentBirthday=true;
 f.future.length=0;
 const late=(id:string,status='confirmed',end='2026-11-07')=>({
  propertyID:property,reservationID:id,status,startDate:'2026-11-03',endDate:end,
  guestList:[{guestID:id,guestName:'Synthetic '+id,birthDate:'1990-11-06'}]
 });
 const prior=[late('late'),late('old','confirmed','2026-11-05'),late('cancelled','cancelled'),late('gone','checked_out'),late('missed','no_show')];
 vi.mocked(fetch).mockImplementation(async(input,init)=>{
  const u=new URL(String(input));
  if(u.pathname.endsWith('/getReservations')&&u.searchParams.get('checkOutFrom')===date&&u.searchParams.get('checkInTo')==='2026-11-05')
   return Response.json({success:true,data:prior});
  return original(input,init);
 });
 const {projection,snapshot}=await run(f.membership());
 expect(projection.bookedBirthdays.map(g=>[g.guestID,g.stayStatus])).toEqual([['current','In house'],['late','Arrival unconfirmed']]);
 expect(snapshot.todayCheck?.birthdays.map(g=>g.guestID)).toEqual(['current']);
 for(const surface of ['house','frontdesk'] as const){
  const h=html(projection,surface);
  expect(h).toContain('Synthetic current');expect(h).toContain('Synthetic late');
  expect(h).toContain('Arrival unconfirmed');expect(h).toContain('2 birthdays during booked stays');
 }
 vi.setSystemTime(now+300000);prior[0].status='no_show';
 expect((await run(f.membership())).projection.bookedBirthdays.map(g=>g.guestID)).toEqual(['current']);
});
it('shows a named birthday before check-in across House/Staff/Front Desk while keeping the in-house count separate',async()=>{
 const f=fixture(),{snapshot,projection}=await run(f.membership());const rows=bookedBirthdayRows(projection.bookedBirthdays,date);
 expect(rows.map(g=>[g.guestID,g.stayStatus])).toEqual([['arriving','Arriving'],['expected','Expected']]);expect(assessBirthdaySource(projection,date,Date.now()).counts.today).toBe(0);expect(snapshot.todayCheck?.birthdays).toEqual([]);expect(birthdayView({...projection,birthdayHistory:undefined,ok:true},date,Date.now(),'SUCCESS').value).not.toBeNull();
 for(const surface of ['house','staff','frontdesk'] as const){const h=html(projection,surface);expect(h).toContain('Synthetic expected');expect(h).toContain('Tomorrow');expect(h).toContain('2026-11-07');expect(h).toContain('Expected');expect(h).toContain('Synthetic arriving');expect(h).toContain('Arriving');expect(h).toContain('Today');expect(h).toContain('In-house birthdays today: 0');for(const id of ['cancelled','no-show','departed'])expect(h).not.toContain('Synthetic '+id);}
 expect(vi.mocked(fetch).mock.calls.filter(([u])=>new URL(String(u)).pathname.endsWith('getReservation'))).toHaveLength(0);
 if(process.env.COORDINATION_EVIDENCE_DIR)writeFileSync(join(process.env.COORDINATION_EVIDENCE_DIR,'booked-projection.json'),JSON.stringify({date,now:Date.now(),bookedBirthdays:projection.bookedBirthdays,inHouseCounts:assessBirthdaySource(projection,date,Date.now()).counts,synthetic:true},null,2));
});
it('does not renew freshness on saved read, retains original times during failure and expires at ten minutes',async()=>{
 const f=fixture(),{projection}=await run(f.membership()),row=projection.bookedBirthdays.find(g=>g.guestID==='expected')!,calls=vi.mocked(fetch).mock.calls.length;vi.setSystemTime(Date.parse(row.confirmedAt)+300000);const h=renderToStaticMarkup(<BookedStayBirthdays rows={projection.bookedBirthdays} date={date} failed/>);expect(h).toContain('Last confirmed');expect(h).toContain(row.confirmedAt);expect(bookedBirthdayRows(projection.bookedBirthdays,date,Date.now(),true).every(g=>g.phase==='LAST_CONFIRMED')).toBe(true);vi.setSystemTime(Date.parse(row.confirmedAt)+600001);expect(bookedBirthdayRows([row],date)[0].phase).toBe('LAST_CONFIRMED');expect(vi.mocked(fetch).mock.calls).toHaveLength(calls);
});
it('withdraws an explicitly removed DOB without erasing saved history',async()=>{
 const f=fixture();await run(f.membership());vi.setSystemTime(now+300000);f.opts.removed=true;const {snapshot,projection}=await run(f.membership(),async()=>{const {cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request');await cloudbedsOperationalRequest('getGuest',{propertyID:property,guestID:'expected',includeGuestRequirements:false},true)});expect(projection.bookedBirthdays.some(g=>g.guestID==='expected')).toBe(false);expect(snapshot.birthdays.evidence?.['g:expected']).toBe('DOB_ABSENT_CONFIRMED');
});
it.each(['cancelled','no_show','checked_out'])('removes a newly %s booked stay from active awareness, retaining the canonical record',async status=>{
 const f=fixture();await run(f.membership());vi.setSystemTime(now+300000);f.future[0].status=status;const {snapshot,projection}=await run(f.membership());expect(projection.bookedBirthdays.some(g=>g.guestID==='expected')).toBe(false);expect(snapshot.birthdays.guests.some(g=>g.guestID==='expected')).toBe(true);
});
it('uses newer independent PMS terminal evidence without renewing the DOB or mutating the saved projection',async()=>{
 const f=fixture(),{projection}=await run(f.membership()),row=projection.bookedBirthdays.find(g=>g.guestID==='expected')!,prior=structuredClone(projection);const presence={date,asOf:new Date(Date.now()+1000).toISOString(),stays:[{reservationID:'expected',status:'cancelled',checkIn:'2026-11-07',checkOut:'2026-11-12'}]};vi.advanceTimersByTime(1000);expect(bookedBirthdayRows(projection.bookedBirthdays,date,Date.now(),false,presence).some(g=>g.guestID==='expected')).toBe(false);expect(projection).toEqual(prior);expect(row.confirmedAt).toBe(prior.bookedBirthdays.find(g=>g.guestID==='expected')!.confirmedAt);
});
it('keeps guest identity separate across a previous checkout and a future valid booking',async()=>{
 const f=fixture();f.future.push({...f.future[0],reservationID:'old',status:'checked_out',guestList:f.future[0].guestList});const {projection}=await run(f.membership());expect(projection.bookedBirthdays.filter(g=>g.guestID==='expected').map(g=>g.reservationID)).toEqual(['expected']);
});
it('does not carry old calendar-date awareness across CDMX midnight',async()=>{
 const f=fixture(),{projection}=await run(f.membership());expect(bookedBirthdayRows(projection.bookedBirthdays,'2026-11-07',Date.parse('2026-11-07T06:00:00Z'))).toEqual([]);
});
it('labels verified occupancy In house and keeps expected birthdays out of that count',async()=>{
 const f=fixture();f.opts.currentBirthday=true;const {projection}=await run(f.membership());expect(projection.bookedBirthdays.find(g=>g.guestID==='current')?.stayStatus).toBe('In house');expect(assessBirthdaySource(projection,date,Date.now()).counts.today).toBe(1);expect(projection.bookedBirthdays).toHaveLength(3);
});
it('does not block booked-stay awareness on an explicit not_checked_in field',async()=>{
 const f=fixture();f.opts.currentBirthday=true;f.current[0].guestList.current.guestStatus='not_checked_in';const {projection}=await run(f.membership());expect(projection.bookedBirthdays.find(g=>g.guestID==='current')?.stayStatus).toBe('Arrival unconfirmed');expect(projection.birthdays).toEqual([]);
});
it('does not treat a reservation with unknown parent status as a confirmed booked stay',async()=>{
 const f=fixture();f.future[0].status='unknown';const {projection}=await run(f.membership());expect(projection.bookedBirthdays.some(g=>g.guestID==='expected')).toBe(false);
});
