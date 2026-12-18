import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {projectCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {canonicalBirthdayProjection} from '@/server/overview-retained-guests';
import {assessBirthdaySource} from '@/domain/birthday-source';
import {birthdayView} from '@/domain/front-desk-birthdays';
import {TodayContextPanel} from '@/components/HouseTodayPanels';
import {TodayBirthdayProgramming} from '@/components/TodayBirthdayProgramming';

const date='2026-12-17',stamp='2026-12-18T01:20:00.000Z',old='2026-12-17T11:41:00.000Z';
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-18T01:23:00Z'))});
afterEach(()=>vi.useRealTimers());
function setup(){
 const guest={guestName:'Synthetic Guest',guestID:'1',reservationID:'a',status:'checked_in',checkIn:'2026-12-15',checkOut:'2026-12-20',birthDate:'1999-02-14'};
 const today:any={date,asOf:stamp,property:{id:'8335835769864192'},counts:{inHouseGuests:1},inHouse:[{...guest,guestCount:1}],arrivals:[],departures:[]};
 const profiles:any[]=[{...guest,birthDate:null}];
 const snapshot:any={date,status:'PARTIAL',refreshSucceeded:true,lastAttemptAt:stamp,horizonEnd:'2026-12-23',
  roster:{guests:[guest,{...guest,reservationID:'past',guestID:'2',birthDate:'1998-12-17'}],observedAt:stamp,observedAtByGuest:{'g:1':stamp},attemptStatus:'PARTIAL',evidence:{'g:1':'DOB_PRESENT'},quality:{status:'PARTIAL',observedPopulation:2,populationComplete:false}},
  birthdays:{guests:[],upcomingBirthdays:[],quality:{status:'PARTIAL'}},
  todayCheck:{date,scope:'VERIFIED_CURRENT_GUESTS',status:'INCOMPLETE',lastAttemptAt:stamp,confirmedAt:old,partialCoverage:true,birthdays:[],upcomingBirthdays:[]}};
 const read=()=>{
  const roster=projectCurrentDobCoverage(today,snapshot,profiles,stamp);
  return canonicalBirthdayProjection(snapshot,{data:today,sync:{syncedAt:stamp}},roster.emptyTodayAsOf);
 };
 return {guest,today,profiles,snapshot,read};
}
it('uses the exact checked-in population on Front Desk and Overview without confirming the wider scan',()=>{
 const {read,snapshot}=setup(),before=JSON.stringify(snapshot);
 const data=read(),a=assessBirthdaySource(data,date,Date.now());
 expect(JSON.stringify(snapshot)).toBe(before);
 expect(a).toMatchObject({phase:'CURRENT',verifiedEmptyToday:true,asOf:stamp,counts:{today:0,tomorrow:null,later:null}});
 expect(birthdayView(data as any,date,Date.now(),'SUCCESS').phase).toBe('CURRENT');
 for(const front of [true,false]){
  const context:any=front?{birthdayAssessment:a,birthdayPhase:a.phase}:{canonicalEvidence:true,evidence:{birthdayDate:date,birthdays:0,birthdayEvidence:{state:a.phase,detail:a.message,verifiedEmptyToday:a.verifiedEmptyToday,asOf:a.asOf}}};
  const html=renderToStaticMarkup(<TodayContextPanel operatingDate={date} pms={null} pmsFailed={false} weather={null} weatherFailed={false} guestIntel={null} guestIntelFailed={false} workQueue={null} workQueueAttempted={false} workState={{}} blockedUnitIDs={new Set()} compactBirthday bookedBirthdays={[]} {...context}/>);
  expect(html).toContain('>No birthdays today<');expect(html).not.toContain('In-house birthdays today: unknown');
 }
 expect(renderToStaticMarkup(<TodayBirthdayProgramming date={date} count={0} state="CURRENT" verifiedEmptyToday/>)).toContain('>No birthdays today<');
 expect(assessBirthdaySource(data,date,Date.now(),true).counts.today).toBeNull();
 expect(assessBirthdaySource(data,date,Date.parse(stamp)+600001).counts.today).toBeNull();
 expect(assessBirthdaySource(data,'2026-12-18',Date.now()).counts.today).toBeNull();
});
it('does not erase a positive check or imply missing guests have no birthdays',()=>{
 const {guest,snapshot,read}=setup();
 guest.birthDate='1999-12-17';
 expect(assessBirthdaySource(read(),date,Date.now()).counts.today).toBeNull();
 const hit={...guest,birthdayInDays:0,birthdayDate:date,birthdayToday:true};
 Object.assign(snapshot.todayCheck,{status:'COMPLETE',birthdays:[hit],upcomingBirthdays:[hit],confirmedAt:stamp});
 expect(assessBirthdaySource(read(),date,Date.now()).counts.today).toBe(1);
});
it('rejects stale, mismatched, withdrawn or incomplete DOB and membership evidence',()=>{
 for(const change of [
  ({guest}:any)=>guest.birthDate=null,({guest}:any)=>guest.birthDate='1999-02-30',
  ({profiles}:any)=>profiles.push({...profiles[0]}),({profiles}:any)=>profiles[0].birthDate='1999-12-17',
  ({today}:any)=>today.asOf=old,({profiles}:any)=>profiles[0].guestID='other',
  ({today}:any)=>today.inHouse[0].guestCountEstimated=true,({today}:any)=>today.counts.inHouseGuests++,
  ({snapshot}:any)=>snapshot.roster.observedAtByGuest['g:1']=old,
  ({snapshot}:any)=>snapshot.roster.attemptEvidence={'g:1':'DOB_ABSENT_CONFIRMED'},
  ({snapshot}:any)=>snapshot.refreshSucceeded=false,({snapshot}:any)=>snapshot.todayCheck.status='FAILED',
  ({snapshot}:any)=>snapshot.roster.departedGuestKeys=['g:1']
 ]){const state=setup();change(state);expect(assessBirthdaySource(state.read(),date,Date.now()).counts.today).toBeNull()}
});
