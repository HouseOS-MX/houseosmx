import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useFrontDeskBirthdays} from '@/lib/use-front-desk-birthdays';
import {TodayContextPanel} from '@/components/HouseTodayPanels';
import {TodayBirthdayProgramming} from '@/components/TodayBirthdayProgramming';
import {FrontDeskDobCoverage} from '@/components/FrontDeskDobCoverage';
import {assessBirthdaySource} from '@/domain/birthday-source';
import type {BirthdaySnapshot} from '@/domain/front-desk-birthdays';
import flameStyles from '@/components/BirthdayCoverageBridge.module.css';

const access=vi.hoisted(()=>({id:'SYN-OWNER',permissions:'ALL' as 'ALL'|string[],properties:['8335835769864192']}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:access.id,role:'Owner'},profile:{id:access.id,permissions:access.permissions,properties:access.properties},verification:'AUTHENTICATED'})}));
const date='2026-11-09',stamp='2026-11-09T18:00:00.000Z',at=Date.parse(stamp);
const guest={guestID:'SYN-G',reservationID:'SYN-R',guestName:'Synthetic retained birthday',birthDate:'2000-11-09',birthdayDate:date,birthdayToday:true,birthdayInDays:0,status:'in_house',checkIn:date,checkOut:'2026-11-12'};
function payload(inHouse:boolean):BirthdaySnapshot{return{ok:true,date,birthdays:inHouse?[guest] as never:[],upcomingBirthdays:inHouse?[guest] as never:[],birthdayHorizonDays:7,bookedBirthdays:[{date,reservationID:guest.reservationID,guestID:guest.guestID,guestName:guest.guestName,birthdayDate:date,birthdayInDays:0,checkIn:date,checkOut:'2026-11-12',stayStatus:inHouse?'In house':'Expected',confirmedAt:stamp,reservationConfirmedAt:stamp}],dobSync:{status:'COMPLETE',lastConfirmedAt:stamp,todayCheck:{date,status:'COMPLETE',scope:'VERIFIED_CURRENT_GUESTS',lastAttemptAt:stamp,confirmedAt:stamp,partialCoverage:true}}}}
let view:ReactTestRenderer|undefined,last:ReturnType<typeof useFrontDeskBirthdays>,mode='good',failure:'screen'|'producer'='screen',inHouse=true;
function Probe({surface}:{surface:'house'|'staff'|'frontdesk'}){
 last=useFrontDeskBirthdays(date);const retained=last.value??last.lastConfirmed??null,assessment=assessBirthdaySource(retained,date,Date.now(),last.refreshFailed);
 return <><TodayContextPanel compactBirthday canonicalEvidence={surface!=='frontdesk'} operatingDate={date} birthdayCalendarDate={date} pms={null} pmsFailed={false} weather={null} weatherFailed={false} guestIntel={null} guestIntelFailed={false} workQueue={null} workQueueAttempted={false} workState={{}} blockedUnitIDs={new Set()} birthdayAllowed={last.phase!=='RESTRICTED'} birthdayAssessment={assessment} birthdayPhase={last.phase} bookedBirthdays={retained?.bookedBirthdays} bookedBirthdayFailed={last.refreshFailed} evidence={{birthdayDate:date,birthdays:assessment.counts.today,bookedBirthdays:retained?.bookedBirthdays,turnovers:0,awaitingVerification:0,birthdayEvidence:{state:last.phase==='RESTRICTED'?'RESTRICTED':assessment.phase,asOf:last.confirmedAt,detail:assessment.message}}} frontDeskBirthdayCoverage={surface==='frontdesk'?render=><FrontDeskDobCoverage compact source={last} calendarDate={date} render={render}/>:undefined}/><TodayBirthdayProgramming date={date} count={assessment.counts.today} lastConfirmedCount={assessment.lastConfirmed?.today} state={last.phase} confirmedAt={last.confirmedAt} bookedBirthdays={retained?.bookedBirthdays} bookedBirthdayFailed={last.refreshFailed}/></>;
}
const text=(n:any):string=>typeof n==='string'?n:Array.isArray(n)?n.map(text).join(''):(n?.children??[]).map(text).join('');
const flames=()=>view!.root.findAllByProps({className:flameStyles.flame});
const tick=async(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms)});
const mount=async(surface:'house'|'staff'|'frontdesk')=>act(async()=>{view=create(<Probe surface={surface}/>)});
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(at);access.id='SYN-OWNER';access.permissions='ALL';access.properties=['8335835769864192'];mode='good';failure='screen';inHouse=true;
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval,clearInterval,addEventListener:vi.fn(),removeEventListener:vi.fn()});
 vi.stubGlobal('fetch',vi.fn(async()=>{
  if(mode==='failure'&&failure==='screen')return Response.json({ok:false,error:'Synthetic saved-read unavailable'},{status:503});
  const row=payload(inHouse);
  if(mode!=='good'){
   row.dobSync!.todayCheck={...row.dobSync!.todayCheck!,status:'FAILED',lastAttemptAt:new Date(Date.now()).toISOString()};
   row.dobSync!.status='FAILED';row.bookedBirthdays!.forEach(g=>{g.retained=true});
  }
  if(mode==='withdrawn'){row.birthdays=[];row.upcomingBirthdays=[];row.bookedBirthdays=[];}
  if(mode==='departed')row.birthdayPresence={date,asOf:new Date(Date.now()).toISOString(),stays:[{reservationID:'SYN-R',status:'checked_out',checkIn:date,checkOut:date}]};
  return Response.json(row);
 }));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.useRealTimers();vi.unstubAllGlobals()});

for(const surface of ['house','staff','frontdesk'] as const)for(const path of ['screen','producer'] as const)for(const status of ['Expected','In house'] as const)it(`${surface}: ${path} failure retains ${status} booked candle, original time and unknown counts until exact expiry`,async()=>{
 failure=path;inHouse=status==='In house';await mount(surface);expect(flames()).toHaveLength(1);expect(text(view!.toJSON())).toContain(`In-house birthdays today: ${inHouse?1:0}`);
 mode='failure';await tick(300000);const retained=last.value??last.lastConfirmed;
 expect(retained?.bookedBirthdays).toHaveLength(1);expect(retained?.bookedBirthdays?.[0].confirmedAt).toBe(stamp);expect(last.confirmedAt).toBe(stamp);
 expect(text(view!.toJSON())).toContain('Last confirmed · current status unconfirmed');expect(text(view!.toJSON())).toContain('In-house birthdays today: unknown');expect(text(view!.toJSON())).toContain(guest.guestName);expect(flames()).toHaveLength(1);
 if(inHouse)expect(text(view!.toJSON())).toContain('Last confirmed in-house birthdays today: 1');
 await tick(300000);expect(flames()).toHaveLength(1);expect(last.confirmedAt).toBe(stamp);
 await tick(1);expect(flames()).toHaveLength(0);expect(text(view!.toJSON())).toContain('In-house birthdays today: unknown');expect(last.confirmedAt).toBe(stamp);
});
for(const path of ['screen','producer'] as const)for(const negative of ['withdrawn','departed'])it(`${path} failure cannot keep candle after newer ${negative} booked evidence`,async()=>{
 failure=path;await mount('frontdesk');mode='failure';await tick(300000);expect(flames()).toHaveLength(1);mode=negative;await tick(60000);
 expect(flames()).toHaveLength(0);expect(view!.root.findAllByProps({'data-booked-birthday-row':true})).toHaveLength(0);
});
it('permission loss masks a retained booked flame immediately',async()=>{await mount('frontdesk');mode='failure';await tick(300000);expect(flames()).toHaveLength(1);access.permissions=[];await act(async()=>view!.update(<Probe surface="frontdesk"/>));expect(flames()).toHaveLength(0);expect(last.phase).toBe('RESTRICTED')});
