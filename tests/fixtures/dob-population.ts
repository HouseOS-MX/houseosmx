import type {GuestSignal} from '@/server/cloudbeds-guest-intelligence';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import type {CloudbedsDobSnapshot} from '@/server/cloudbeds-dob-snapshot';
import {reconcileCurrentDobProfiles} from '@/server/cloudbeds-dob-population';
import {dobGuestKey,type DobEvidence} from '@/server/cloudbeds-dob';

export const date='2026-10-03',at='2026-10-03T13:00:00Z';
export function dobGuest(id:string,dob:string|null='1990-01-01',overrides:Partial<GuestSignal>={}):GuestSignal{
 return{reservationID:`r-${id}`,guestID:id,guestName:`Synthetic ${id}`,birthDate:dob,checkIn:date,checkOut:'2026-10-05',status:'checked_in',birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null,...overrides};
}
export function dobToday(rows:GuestSignal[],extra=0,asOf=at,serviceDate=date):CloudbedsTodaySnapshot{
 const current=reconcileCurrentDobProfiles(rows),counts=new Map<string,number>();
 for(const guest of current)counts.set(guest.reservationID,(counts.get(guest.reservationID)??0)+1);
 if(extra)counts.set('unobserved-current-reservation',extra);
 return{ok:true,date:serviceDate,asOf,source:'CLOUDBEDS_PMS',propertyID:'8335835769864192',counts:{inHouseGuests:current.length+extra},inHouse:[...counts].map(([reservationID,guestCount])=>({reservationID,guestCount,guestCountEstimated:false,status:'checked_in'})),arrivals:[],departures:[],housekeeping:[]} as unknown as CloudbedsTodaySnapshot;
}
export function dobSnapshot(rows:GuestSignal[],options:{expected?:number;complete?:boolean;status?:CloudbedsDobSnapshot['status'];evidence?:Record<string,DobEvidence>;observed?:number;stamp?:string;serviceDate?:string}={}):CloudbedsDobSnapshot{
 const complete=options.complete??true,stamp=options.stamp??at;
 const diagnostics={candidates:rows.length,profileLookups:rows.length,profileSuccesses:rows.length,datesFound:rows.filter(row=>row.birthDate).length,lookupFailures:0,sourceObserved:true,unresolved:0,complete};
 return{schemaVersion:1,date:options.serviceDate??date,horizonEnd:'2026-10-09',lastAttemptAt:stamp,status:options.status??(complete?'COMPLETE':'PARTIAL'),message:'Synthetic isolated coverage fixture',roster:{guests:rows,evidence:options.evidence??Object.fromEntries(rows.map(row=>[dobGuestKey(row),row.birthDate?'DOB_PRESENT':complete?'DOB_ABSENT_CONFIRMED':'UNCONFIRMED'])),attemptStatus:complete?'COMPLETE':'PARTIAL',observedAt:stamp,quality:{status:complete?'COMPLETE':'PARTIAL',expectedPopulation:options.expected??rows.length,observedPopulation:options.observed??rows.length,confirmedDobs:rows.filter(row=>row.birthDate).length,unresolved:0,populationComplete:complete},diagnostics,confirmedAt:complete?stamp:null},birthdays:{guests:[],upcomingBirthdays:[],quality:{status:'PARTIAL',expectedPopulation:null,observedPopulation:0,confirmedDobs:0,unresolved:0,populationComplete:false},diagnostics,confirmedAt:null}};
}
