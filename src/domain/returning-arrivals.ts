import type {CloudbedsGuestIntelligence,GuestSignal} from '@/server/cloudbeds-guest-intelligence';
import type {CloudbedsStay,CloudbedsTodaySnapshot} from '@/server/cloudbeds';

export const RETURNING_ARRIVAL_BASIS='COMPLETED_PRIOR_GUEST_ID_STAYS' as const;
export type ArrivalHistory='RETURNING'|'FIRST_STAY'|'UNKNOWN';
export type ArrivalChange='ADDED_SINCE_BRIEF'|'HISTORY_NOW_CONFIRMED'|null;
export type ReturningArrivalGuest={
 key:string;reservationID:string;guestID:string;guestName:string;checkIn:string;checkOut:string;
 history:ArrivalHistory;confirmedAt:string|null;retained:boolean;stayCount:number|null;lastStayDate:string|null;change:ArrivalChange;
};
export type ArrivalReservation={reservationID:string;guestName:string;status:string;guestCount:number|null;estimatedArrivalTime:string|null;missingProfiles:number|null};
export type ReturningArrivalLane={
 reservations:ArrivalReservation[];members:ReturningArrivalGuest[];returning:ReturningArrivalGuest[];
 expectedGuests:number|null;identifiedGuests:number;pendingHistory:number;missingProfiles:number|null;knownFirstStays:number;
 membershipComplete:boolean;profilesComplete:boolean;complete:boolean;confirmedReturning:number|null;
};
export type ReturningArrivalsBaseline={
 version:1;propertyId:string;date:string;sourceAsOf:string;reservationIds:string[];reservationsComplete:boolean;
 members:Array<{key:string;history:ArrivalHistory}>;profilesComplete:boolean;
 view?:{returning:ReturningArrivalGuest[];reservations:number;expectedGuests:number|null;pendingHistory:number;missingProfiles:number|null;confirmedReturning:number|null;complete:boolean};
};
export type ReturningArrivalsView={
 ok:true;version:1;propertyId:string;date:string;sourceAsOf:string;historySourceAsOf:string|null;
 freshness:'CURRENT'|'LAST_CONFIRMED';membershipFreshness:'CURRENT'|'LAST_CONFIRMED';historySource:'AVAILABLE'|'UNAVAILABLE';
 baseline:{status:'AVAILABLE'|'PARTIAL'|'UNAVAILABLE';publishedAt:string|null;sourceAsOf:string|null};
 arriving:ReturningArrivalLane;inHouse:ReturningArrivalLane;
};
export type ArrivalProjectionInput={
 date:string;propertyId:string;today:CloudbedsTodaySnapshot;guests:CloudbedsGuestIntelligence|null;
 baseline?:unknown;publishedAt?:string|null;now?:number;allowSynthetic?:boolean;
};
const freshHistoryMs=15*60_000,membershipMaxAgeMs=15*60_000,currentMs=5*60_000;
const date=(v:unknown)=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(v))return null;const day=v.slice(0,10),time=Date.parse(day+'T12:00:00Z');return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===day?day:null;};
const stamp=(v:unknown,now:number)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=now?Date.parse(v):null;
const id=(v:unknown)=>typeof v==='string'&&v&&v===v.trim()&&v!=='unknown'?v:null;
const status=(v:unknown)=>typeof v==='string'?v.trim().toLowerCase():'';
const expected=(s:string)=>s==='confirmed'||s==='not_confirmed';
export const returningArrivalKey=(g:{reservationID:string;guestID:string;checkIn:string;checkOut:string})=>JSON.stringify([g.reservationID,g.guestID,g.checkIn,g.checkOut]);

function validStay(row:CloudbedsStay,day:string,inHouse:boolean){
 const start=date(row.checkIn),end=date(row.checkOut),s=status(row.status);
 return Boolean(id(row.reservationID)&&start&&end&&end>=start&&(inHouse?s==='checked_in'&&start<=day&&end>=day:start===day&&(expected(s)||s==='checked_in')));
}
function uniqueStays(rows:CloudbedsStay[],day:string,inHouse:boolean){
 const result=new Map<string,CloudbedsStay>(),conflicts=new Set<string>();let invalid=0;
 for(const row of rows){
  const s=status(row.status),start=date(row.checkIn);
  if(['canceled','cancelled','no_show','checked_out'].includes(s)||start&&(!inHouse&&start!==day))continue;
  if(!validStay(row,day,inHouse)){invalid++;continue;}
  const previous=result.get(row.reservationID);
  if(previous&&JSON.stringify([previous.checkIn,previous.checkOut,previous.status,previous.guestCount])!==JSON.stringify([row.checkIn,row.checkOut,row.status,row.guestCount]))conflicts.add(row.reservationID);
  else result.set(row.reservationID,row);
 }
 for(const key of conflicts)result.delete(key);
 return{rows:[...result.values()],invalid:invalid+conflicts.size};
}
function classify(g:GuestSignal,now:number):{history:ArrivalHistory;confirmedAt:string|null;retained:boolean}{
 const confirmed=stamp(g.returningHistory?.confirmedAt,now),checked=stamp(g.returningHistory?.checkedAt,now);
 if(confirmed===null||checked===null||checked<confirmed)return{history:'UNKNOWN',confirmedAt:null,retained:false};
 const prior=date(g.lastStayDate),start=date(g.checkIn);
 if(g.returning===true&&Number.isInteger(g.stayCount)&&g.stayCount!>=2&&prior&&start&&prior<start)return{history:'RETURNING',confirmedAt:g.returningHistory!.confirmedAt,retained:g.returningHistory?.retained===true||now-confirmed>=freshHistoryMs};
 if(g.returning===false&&now-confirmed<freshHistoryMs&&now-checked<freshHistoryMs&&g.stayCount===1)return{history:'FIRST_STAY',confirmedAt:g.returningHistory!.confirmedAt,retained:false};
 return{history:'UNKNOWN',confirmedAt:null,retained:false};
}
function lane(stays:CloudbedsStay[],signals:GuestSignal[],membershipComplete:boolean,now:number):ReturningArrivalLane{
 const members:ReturningArrivalGuest[]=[],reservations:ArrivalReservation[]=[];let total:number|null=0,missing:number|null=0,conflict=false;
 for(const stay of stays){
  const count=Number.isInteger(stay.guestCount)&&stay.guestCount>0&&!stay.guestCountEstimated?stay.guestCount:null;
  const matches=new Map<string,GuestSignal>(),collisions=new Set<string>();
  for(const g of signals){
   if(g.reservationID!==stay.reservationID||!id(g.guestID)||date(g.checkIn)!==date(stay.checkIn)||date(g.checkOut)!==date(stay.checkOut))continue;
   const gs=status(g.status),ss=status(stay.status);
   if(gs!==ss&&!(ss==='checked_in'&&expected(gs)))continue;
   const old=matches.get(g.guestID!);
   if(old&&JSON.stringify([old.returning,old.returningHistory,old.stayCount])!==JSON.stringify([g.returning,g.returningHistory,g.stayCount]))collisions.add(g.guestID!);
   else matches.set(g.guestID!,g);
  }
  for(const key of collisions)matches.delete(key);
  const gap=count===null?null:Math.max(0,count-matches.size);
  if(count===null||matches.size>count||collisions.size)conflict=true;
  total=total===null||count===null?null:total+count;missing=missing===null||gap===null?null:missing+gap;
  reservations.push({reservationID:stay.reservationID,guestName:stay.guestName,status:status(stay.status),guestCount:count,estimatedArrivalTime:stay.estimatedArrivalTime,missingProfiles:gap});
  for(const g of matches.values()){
   const member={reservationID:g.reservationID,guestID:g.guestID!,checkIn:date(g.checkIn)!,checkOut:date(g.checkOut)!};
   members.push({...member,key:returningArrivalKey(member),guestName:g.guestName,...classify(g,now),stayCount:g.stayCount,lastStayDate:date(g.lastStayDate),change:null});
  }
 }
 const returning=[...new Map(members.filter(g=>g.history==='RETURNING').map(g=>[g.guestID,g])).values()],pendingHistory=members.filter(g=>g.history==='UNKNOWN').length;
 const profilesComplete=missing===0&&!conflict&&total===members.length,complete=membershipComplete&&profilesComplete&&pendingHistory===0;
 return{reservations,members,returning,expectedGuests:total,identifiedGuests:members.length,pendingHistory,missingProfiles:missing,knownFirstStays:members.filter(g=>g.history==='FIRST_STAY').length,membershipComplete,profilesComplete,complete,confirmedReturning:returning.length||complete?returning.length:null};
}
function baseline(value:unknown,propertyId:string,day:string,now:number):ReturningArrivalsBaseline|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const b=value as ReturningArrivalsBaseline;
 if(b.version!==1||b.propertyId!==propertyId||b.date!==day||stamp(b.sourceAsOf,now)===null||!Array.isArray(b.reservationIds)||b.reservationIds.length>1000||new Set(b.reservationIds).size!==b.reservationIds.length||b.reservationIds.some(r=>!id(r))||!Array.isArray(b.members)||b.members.length>2000||typeof b.reservationsComplete!=='boolean'||typeof b.profilesComplete!=='boolean')return null;
 if(b.members.some(m=>!m||typeof m.key!=='string'||!['RETURNING','FIRST_STAY','UNKNOWN'].includes(m.history))||new Set(b.members.map(m=>m.key)).size!==b.members.length)return null;
 for(const member of b.members){try{const key=JSON.parse(member.key);if(!Array.isArray(key)||key.length!==4||!id(key[0])||!id(key[1])||date(key[2])!==day||date(key[3])!==key[3]||key[3]<day||!b.reservationIds.includes(key[0]))return null;}catch{return null;}}
 return b;
}
export function projectReturningArrivals(input:ArrivalProjectionInput):ReturningArrivalsView{
 const now=input.now??Date.now(),p=input.today,day=input.date;
 if(date(day)!==day||p?.property?.id!==input.propertyId||p.date!==day||stamp(p.asOf,now)===null||now-Date.parse(p.asOf)>membershipMaxAgeMs||!Array.isArray(p.arrivals)||!Array.isArray(p.inHouse)||p.arrivals.length>1000||p.inHouse.length>1000)throw new Error('Current saved arrival membership is unavailable.');
 const g=input.guests,historyAvailable=Boolean(g&&g.date===day&&g.returningHistoryPropertyID===input.propertyId&&g.returningGuestsBasis===RETURNING_ARRIVAL_BASIS&&(g.source==='CLOUDBEDS_PMS'||input.allowSynthetic&&g.source==='SYNTHETIC_PREVIEW')&&stamp(g.asOf,now)!==null&&now-Date.parse(g.asOf)<=membershipMaxAgeMs&&Array.isArray(g.guests)&&g.guests.length<=2000);
 const membershipCurrent=now-Date.parse(p.asOf)<=currentMs,current=membershipCurrent&&historyAvailable&&now-Date.parse(g!.asOf)<=currentMs;
 const signals=historyAvailable?g!.guests:[],arrivals=uniqueStays(p.arrivals,day,false),inHouse=uniqueStays(p.inHouse,day,true);
 const completeArrivals=arrivals.invalid===0&&Number.isInteger(p.counts.arrivals)&&p.counts.arrivals===arrivals.rows.length;
 const completeInHouse=inHouse.invalid===0&&Number.isInteger(p.counts.inHouseReservations)&&p.counts.inHouseReservations===inHouse.rows.length;
 const arriving=lane(arrivals.rows.filter(s=>expected(status(s.status))),signals,completeArrivals&&membershipCurrent,now),house=lane(inHouse.rows,signals,completeInHouse&&membershipCurrent,now);
 if(!current)for(const l of [arriving,house]){l.complete=false;if(l.confirmedReturning===0)l.confirmedReturning=null;}
 const publishedAt=stamp(input.publishedAt,now)!==null?input.publishedAt!:null,b=publishedAt?baseline(input.baseline,input.propertyId,day,now):null;
 const usable=b&&Date.parse(b.sourceAsOf)<=Date.parse(publishedAt!);
 if(usable&&current&&Date.parse(p.asOf)>=Date.parse(b.sourceAsOf)){
  const original=new Map(b.members.map(m=>[m.key,m.history]));
  for(const row of arriving.returning){
   if(b.reservationsComplete&&!b.reservationIds.includes(row.reservationID))row.change='ADDED_SINCE_BRIEF';
   else if(original.has(row.key)&&original.get(row.key)!=='RETURNING'&&(Date.parse(g!.asOf)>=Date.parse(b.sourceAsOf)||Date.parse(row.confirmedAt||'')>=Date.parse(b.sourceAsOf)))row.change='HISTORY_NOW_CONFIRMED';
  }
 }
 arriving.returning.sort((a,b)=>Number(Boolean(b.change))-Number(Boolean(a.change))||(Date.parse(b.confirmedAt||'')||0)-(Date.parse(a.confirmedAt||'')||0)||a.guestName.localeCompare(b.guestName));
 return{ok:true,version:1,propertyId:input.propertyId,date:day,sourceAsOf:p.asOf,historySourceAsOf:historyAvailable?g!.asOf:null,freshness:current?'CURRENT':'LAST_CONFIRMED',membershipFreshness:membershipCurrent?'CURRENT':'LAST_CONFIRMED',historySource:historyAvailable?'AVAILABLE':'UNAVAILABLE',baseline:{status:usable?(b.reservationsComplete&&b.profilesComplete?'AVAILABLE':'PARTIAL'):'UNAVAILABLE',publishedAt,sourceAsOf:usable?b.sourceAsOf:null},arriving,inHouse:house};
}
export function captureReturningArrivalsBaseline(input:ArrivalProjectionInput):ReturningArrivalsBaseline{
 const view=projectReturningArrivals({...input,baseline:null,publishedAt:null}),allToday=uniqueStays(input.today.arrivals,input.date,false),todayHouse=allToday.rows.filter(s=>status(s.status)==='checked_in');
 const members=[...view.arriving.members,...view.inHouse.members.filter(m=>todayHouse.some(s=>s.reservationID===m.reservationID))];
 const total=allToday.rows.every(s=>Number.isInteger(s.guestCount)&&s.guestCount>0&&!s.guestCountEstimated)?allToday.rows.reduce((n,s)=>n+s.guestCount,0):null;
 return{version:1,propertyId:input.propertyId,date:input.date,sourceAsOf:view.sourceAsOf,reservationIds:allToday.rows.map(r=>r.reservationID).sort(),reservationsComplete:view.arriving.membershipComplete,members:members.map(({key,history})=>({key,history})).sort((a,b)=>a.key.localeCompare(b.key)),profilesComplete:total!==null&&total===members.length,view:{returning:view.arriving.returning,reservations:view.arriving.reservations.length,expectedGuests:view.arriving.expectedGuests,pendingHistory:view.arriving.pendingHistory,missingProfiles:view.arriving.missingProfiles,confirmedReturning:view.arriving.confirmedReturning,complete:view.arriving.complete}};
}
