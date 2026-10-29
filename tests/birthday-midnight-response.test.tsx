import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useGuestIntelligence} from '@/lib/use-guest-intelligence';

let tree:ReactTestRenderer|undefined,view:ReturnType<typeof useGuestIntelligence>;
const start=Date.parse('2026-10-29T05:58:50Z'); // 23:58:50, Mexico City.
function Probe(){view=useGuestIntelligence(true,'CONTROL-SYNTHETIC');return <span>{view.birthday?.phase??'baseline'}</span>}
const response=(date:string,confirmedAt:string,retained=false)=>{
 const person={reservationID:'SYN-R',guestID:'SYN-G',guestName:'SYNTHETIC ONLY',birthdayDate:date,birthdayInDays:0,birthdayToday:true,birthDate:'2000-10-29'};
 return {ok:true,date,retained,asOf:confirmedAt,sync:{syncedAt:confirmedAt},guests:[],birthdays:[person],upcomingBirthdays:[person],birthdayHorizonDays:7,dobSync:{status:'COMPLETE',lastConfirmedAt:confirmedAt,quality:{birthdays:{status:'COMPLETE',populationComplete:true,unresolved:0},roster:{status:'COMPLETE'}}},guestDataCoverage:{birthdayAlertsComplete:true,populationComplete:true}};
};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(start);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',globalThis);});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.restoreAllMocks();vi.useRealTimers();vi.unstubAllGlobals();});

it.skipIf(process.env.REVIEW_REPO?.includes('baseline'))('preserves new-day retained birthdays when a previous-day full response arrives late',async()=>{
 let fullReads=0,finishPreviousDay!:(r:Response)=>void;
 const old='2026-10-28',today='2026-10-29';
 vi.stubGlobal('fetch',vi.fn((url:string)=>{
  const now=Date.now(),date=now>=Date.parse('2026-10-29T06:00:00Z')?today:old;
  if(url.includes('retained'))return Promise.resolve(Response.json(response(date,new Date(now).toISOString(),true)));
  if(++fullReads===2)return new Promise<Response>(resolve=>{finishPreviousDay=resolve});
  return Promise.resolve(Response.json(response(date,new Date(now).toISOString())));
 }));
 await act(async()=>{tree=create(<Probe/>)});
 // At 23:59:50 the second full read begins; it remains pending across midnight.
 await act(async()=>{await vi.advanceTimersByTimeAsync(60000)});
 // Reopen/retry at 00:00:05: retained delivery succeeds while old full work remains pending.
 await act(async()=>{await vi.advanceTimersByTimeAsync(15000);view.retry();});
 expect(view.summary?.date).toBe(today);expect(view.summary?.birthday?.count).toBe(1);
 await act(async()=>{finishPreviousDay(Response.json(response(old,'2026-10-29T05:59:50Z')))});
 console.info(JSON.stringify({scenario:'late previous-day full after new retained',phase:view.birthday?.phase,currentBirthdayDate:view.birthday?.value?.date??null,summaryDate:view.summary?.date,summaryBirthdayPhase:view.summary?.birthday?.phase,summaryCount:view.summary?.birthday?.count}));
 expect(view.summary?.birthday?.count).toBe(1);expect(view.birthday.value?.date).toBe(today);expect(view.birthday.phase).toBe('CURRENT');
});
