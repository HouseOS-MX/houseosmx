import {barDailyGoal} from './bar-goals';
import {shiftServiceDate} from '@/domain/reporting-period';
export {BAR_REPORT_PROPERTY,BAR_REPORT_PERMISSIONS,canReadBarPerformance} from './bar-performance-access';
export type BarProduct={name:string;category:string|null;sku?:string;units:number;net:number;zeroUnits:number};
export type BarReportHour={hour:number;calendarDate:string;net:number|null;checks:number|null;positiveChecks:number|null;zeroChecks:number|null;units:number|null;zeroUnits:number|null;discounts:number|null;taps:number|null;teams:number|null;bar:string|null;fd:string|null;weather:{reports:number;tempC:number|null;windKmh:number|null;codes:string|null;first:string|null;last:string|null}|null;products:BarProduct[]|null};
export type BarRosterRow={date:string;start:string;end:string;endDate:string;person:string;function:string;position:string;status:string;knownIdentity:boolean;location?:string};
export type BarCountry={code:string;name:string;nationality:number;represented:number;residenceFallback:number;taps:number|null};
export type BarReportEvent={result?:{participants:number|null;barRevenue:number|null;basis?:string};lead?:string;id:string|null;title:string;type:string;start:string;end:string;status:string;unique:number|null;peak:number|null;average:number|null;notes:string;facts:Array<{metric:string;value:unknown;source:unknown;verification:unknown;at?:string;salesBasis?:string}>;invitationTasks:Array<{task:string;status:string;department:string;scheduledAt?:string}>;doneInvites:number;allInvites:number};
export type BarReportDay={gameRevision?:number;gameTeams?:Array<{code:string;taps:number}>;weatherReadAt?:string;date:string;basis:'SAVED_ARCHIVE'|'SAVED_OVERNIGHT'|'RETAINED_STUDY'|'UNAVAILABLE';sourceAt:string|null;contextAt:string|null;contextNote?:string;calendarNet:number|null;net:number|null;checks:number|null;units:number|null;discounts:number|null;guestAt:string|null;occupancy:number|null;guests:number|null;arrivals:number|null;taps:number|null;countries:BarCountry[]|null;unknownNationality:number|null;unknownCountry:number|null;roster:BarRosterRow[]|null;events:BarReportEvent[]|null;hours:BarReportHour[];referenceNet:number|null;referenceDifference:number|null;limitation:string};
export type BarPerformancePeriod={counter?:ReturnType<typeof import('./bar-counter').assessCounter>;propertyId:string;propertyName:'Apapacho';currency:'MXN';startDate:string;endDate:string;generatedAt:string;reference:{startDate:string;endDate:string;capturedAt:string;weatherCapturedAt:string;toolsRevision:number;gameRevision:number;sourceSheet:string;sourceHash:string};days:BarReportDay[];comparisons:BarReportDay[];archiveRead:'AVAILABLE'|'UNAVAILABLE';target:{amount:number|null;byDate?:Record<string,number>;basis:'DATED_CALENDAR_DAY'|'CURRENT_RULE_CALENDAR_DAY';historicalEffectiveDatesVerified:boolean};};
export type BarPerformanceReport=BarPerformancePeriod&{comparison?:BarPerformancePeriod;weekdayBaseline?:BarPerformancePeriod|null};

// Match each date once, with the closest earlier block of the same weekdays.
// Inputs have already passed barReportDates (1–31 consecutive service nights).
export function previousWeekdays(start:string,end:string){
 const nights=1+Math.round((Date.parse(end)-Date.parse(start))/86400000);
 const offset=-7*Math.ceil(nights/7);
 return {start:shiftServiceDate(start,offset),end:shiftServiceDate(end,offset)};
}

export function barReportDates(start:string,end:string,today:string){
 const valid=(d:string)=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T12:00Z'))&&new Date(d+'T12:00Z').toISOString().slice(0,10)===d;
 if(!valid(start)||!valid(end)||end<start||end>today)throw Error('Choose valid dates in order, no later than today.');
 const count=Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;
 if(count>31)throw Error('Choose up to 31 service nights.');
 return Array.from({length:count},(_,i)=>shiftServiceDate(start,i));
}
export function emptyBarDay(date:string):BarReportDay{
 return{date,basis:'UNAVAILABLE',sourceAt:null,contextAt:null,calendarNet:null,net:null,checks:null,units:null,discounts:null,guestAt:null,occupancy:null,guests:null,arrivals:null,taps:null,countries:null,unknownNationality:null,unknownCountry:null,roster:null,events:null,referenceNet:null,referenceDifference:null,limitation:'No certified saved POS coverage. Unknown is not zero.',hours:Array.from({length:24},(_,i)=>{const hour=(i+7)%24;return{hour,calendarDate:hour<7?shiftServiceDate(date,1):date,net:null,checks:null,positiveChecks:null,zeroChecks:null,units:null,zeroUnits:null,discounts:null,taps:null,teams:null,bar:null,fd:null,weather:null,products:null}})};
}
export const barRound=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
export function barTotal<T>(rows:T[],read:(row:T)=>number|null){const values=rows.map(read);return values.some(v=>v===null)?null:barRound((values as number[]).reduce((a,b)=>a+b,0));}
export function barMedian(values:number[]){const a=[...values].sort((a,b)=>a-b);return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.ceil((a.length-1)/2)])/2:null;}
export const barWeekday=(date:string)=>new Date(date+'T12:00Z').getUTCDay();
export function barPeers(day:BarReportDay,candidates:BarReportDay[]){return candidates.filter(x=>x.date!==day.date&&barWeekday(x.date)===barWeekday(day.date)&&x.net!==null);}
export function barHourPeers(day:BarReportDay,hour:number,candidates:BarReportDay[]){return barPeers(day,candidates).flatMap(d=>{const h=d.hours.find(x=>x.hour===hour);return h?.net==null?[]:[h.net]});}
export function barLargestHourGaps(day:BarReportDay,candidates:BarReportDay[]){
 return day.hours.flatMap(h=>{const peers=barHourPeers(day,h.hour,candidates),median=barMedian(peers);return h.net===null||median===null||h.net>=median?[]:[{hour:h.hour,net:h.net,median,gap:barRound(h.net-median),sample:peers.length}]}).sort((a,b)=>a.gap-b.gap).slice(0,3);
}
export function barGoalStreak(date:string,days:BarReportDay[],target?:number){
 let count=0,current=date;const byDate=new Map(days.map(d=>[d.date,d]));
 for(let i=0;i<62;i++){const value=byDate.get(current)?.calendarNet;if(value==null)return{count,complete:false};if(value>=(target??barDailyGoal(current)))return{count,complete:true};count++;current=shiftServiceDate(current,-1);}
 return{count,complete:false};
}
export function barObservation(day:BarReportDay,peers:BarReportDay[]){
 const sample=barPeers(day,peers),median=barMedian(sample.map(x=>x.net!)),strongest=[...sample].sort((a,b)=>b.net!-a.net!)[0]??null;
 const evening=(d:BarReportDay)=>barTotal(d.hours.filter(h=>h.hour>=19||h.hour<7),h=>h.net);
 return{sample:sample.length,median,gap:day.net===null||median===null?null:barRound(day.net-median),gapPct:day.net===null||median===null||median===0?null:(day.net/median-1)*100,strongest,lateSales:evening(day),lateChecks:barTotal(day.hours.filter(h=>h.hour>=19||h.hour<7),h=>h.checks)};
}
