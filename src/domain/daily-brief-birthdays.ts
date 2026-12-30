import type {PublishedDailyHouseBrief} from '@/server/published-daily-house-brief';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import {guestMomentKey} from './guest-moments';
import {terminalBirthdayStay} from './booked-birthdays';

type Stay = {reservationID:string; status?:string|null; checkOut?:string|null};
type Snapshot = Pick<CloudbedsTodaySnapshot,'inHouse'|'arrivals'|'departures'>;

/** Confirm a departure by reservation, never by a matching name or a missing row.
 * A scheduled departure today still permits recognition before checkout. */
export function briefBirthdayData(data:PublishedDailyHouseBrief['data'],date:string,latest?:Snapshot){
 const {guests,guestMoments}=data;
 const rows=guests?.upcomingBirthdays??[];
 const ended=new Set<string>();
 const present=new Set<string>();
 const known=(id:string)=>!!id&&id!=='unknown';
 const terminal=(s:Stay)=>terminalBirthdayStay(s.status||'')||Boolean(s.checkOut&&s.checkOut.slice(0,10)<date);
 // Only a newer in-house record can override a departure in the saved brief.
 for(const stay of latest?.inHouse??[]){
  if(known(stay.reservationID)&&!terminal(stay))present.add(stay.reservationID);
 }
 for(const source of [latest,data.today]){
  if(!source)continue;
  for(const stay of [...(source.departures??[]),...(source.arrivals??[]),...(source.inHouse??[])]){
   if(known(stay.reservationID)&&terminal(stay)&&!present.has(stay.reservationID))ended.add(stay.reservationID);
  }
 }
 for(const row of rows)if(known(row.reservationID)&&terminal(row)&&!present.has(row.reservationID))ended.add(row.reservationID);
 const departed=(stay:Stay)=>known(stay.reservationID)?ended.has(stay.reservationID):terminal(stay);
 const remaining=rows.filter(g=>!departed(g));
 const moments=Object.entries(guestMoments??{});
 const live=moments.filter(([,record])=>{
  if(record.kind!=='BIRTHDAY')return true;
  if(ended.has(record.reservationID))return false;
  const facts=record.sourceFacts;
  return !facts||facts.reservationID!==record.reservationID||present.has(record.reservationID)||!terminal(facts);
 });
 if(remaining.length===rows.length&&live.length===moments.length)return data;
 const planning={...guests?.birthdayPlanning};
 for(const g of rows)if(departed(g))delete planning[guestMomentKey(g.reservationID,g.guestID,g.guestName)];
 return {...data,guests:guests?{...guests,upcomingBirthdays:remaining,birthdayPlanning:planning}:null,guestMoments:Object.fromEntries(live)};
}
