import {readSharedDocumentFields} from '@/server/house-store';
import {BAR_REPORT_PROPERTY,barReportDates,barTotal,type BarPerformanceReport,type BarReportDay} from '@/domain/bar-performance-report';
import {shiftServiceDate} from '@/domain/reporting-period';

export const BAR_REFERENCE_SCOPE='bar-performance-reference-v1:'+BAR_REPORT_PROPERTY;
export type BarReference=BarPerformanceReport['reference']&{version:1;propertyId:string;days:BarReportDay[]};
export const EMPTY_BAR_REFERENCE:BarReference={version:1,propertyId:BAR_REPORT_PROPERTY,startDate:'',endDate:'',capturedAt:'Unavailable',weatherCapturedAt:'Unavailable',toolsRevision:0,gameRevision:0,sourceSheet:'',sourceHash:'',days:[]};
const object=(x:unknown):Record<string,unknown>=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const count=(x:unknown):x is number=>finite(x)&&Number.isSafeInteger(x)&&x>=0;
const text=(x:unknown)=>typeof x==='string'?x:'';
const safeClock=(x:unknown)=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&Date.parse(x)<=Date.now();
/** Versioned private report input. Never committed as operational data or written by a GET. */
export function parseBarReference(input:unknown):BarReference|null{
 const r=object(input);
 if(r.version!==1||r.propertyId!==BAR_REPORT_PROPERTY||!safeClock(r.capturedAt)||!safeClock(r.weatherCapturedAt)||!Number.isSafeInteger(r.toolsRevision)||!Number.isSafeInteger(r.gameRevision)||!/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]+\//.test(text(r.sourceSheet))||! /^[a-f0-9]{64}$/.test(text(r.sourceHash))||!Array.isArray(r.days))return null;
 let dates:string[];try{dates=barReportDates(text(r.startDate),text(r.endDate),new Date().toISOString().slice(0,10))}catch{return null;}
 if(r.days.length!==dates.length)return null;
 const days:BarReportDay[]=[];
 for(let i=0;i<dates.length;i++){
  const d=object(r.days[i]),date=dates[i];if(d.date!==date||!Array.isArray(d.hours)||d.hours.length!==24||!finite(d.net)||!count(d.checks)||!finite(d.units)||!finite(d.calendarNet))return null;
  const hours:BarReportDay['hours']=[];
  for(let j=0;j<24;j++){
   const h=object(d.hours[j]),hour=(j+7)%24;if(h.hour!==hour||h.calendarDate!==(hour<7?shiftServiceDate(date,1):date)||!['net','checks','positiveChecks','zeroChecks','units','zeroUnits','discounts','taps','teams'].every(k=>finite(h[k]))||!['checks','positiveChecks','zeroChecks','taps','teams'].every(k=>count(h[k]))||!Array.isArray(h.products))return null;
   const wx=object(h.weather),weather=h.weather&&finite(wx.reports)&&finite(wx.tempC)?{reports:wx.reports,tempC:wx.tempC,windKmh:finite(wx.windKmh)?wx.windKmh:null,codes:typeof wx.codes==='string'?wx.codes:null,first:typeof wx.first==='string'?wx.first:null,last:typeof wx.last==='string'?wx.last:null}:null;
   const products=[];for(const raw of h.products){const p=object(raw);if(typeof p.name!=='string'||!finite(p.units)||!finite(p.net)||!finite(p.zeroUnits))return null;products.push({name:p.name,category:typeof p.category==='string'?p.category:null,...(typeof p.sku==='string'?{sku:p.sku}:{}),units:p.units,net:p.net,zeroUnits:p.zeroUnits});}
   hours.push({hour,calendarDate:text(h.calendarDate),net:h.net as number,checks:h.checks as number,positiveChecks:h.positiveChecks as number,zeroChecks:h.zeroChecks as number,units:h.units as number,zeroUnits:h.zeroUnits as number,discounts:h.discounts as number,taps:h.taps as number,teams:h.teams as number,bar:typeof h.bar==='string'?h.bar:null,fd:typeof h.fd==='string'?h.fd:null,weather,products});
  }
  if(barTotal(hours,h=>h.net)!==d.net||barTotal(hours,h=>h.checks)!==d.checks||barTotal(hours,h=>h.units)!==d.units)return null;
  const countries:NonNullable<BarReportDay['countries']>=[];if(!Array.isArray(d.countries))return null;
  for(const raw of d.countries){const c=object(raw);if(!['nationality','represented','residenceFallback','taps'].every(k=>count(c[k]))||Number(c.nationality)+Number(c.residenceFallback)!==c.represented)return null;countries.push({code:text(c.code),name:text(c.name),nationality:c.nationality as number,represented:c.represented as number,residenceFallback:c.residenceFallback as number,taps:c.taps as number});}
  const roster:NonNullable<BarReportDay['roster']>=[];if(!Array.isArray(d.roster))return null;
  for(const raw of d.roster){const p=object(raw);if(!['Bar','Front Desk','Night'].includes(text(p.function))||p.status!=='PUBLISHED')return null;roster.push({date:text(p.date),start:text(p.start),end:text(p.end),endDate:text(p.endDate),person:text(p.person),function:text(p.function),position:text(p.position),status:'PUBLISHED',knownIdentity:p.knownIdentity===true});}
  const events:NonNullable<BarReportDay['events']>=[];if(!Array.isArray(d.events))return null;
  for(const raw of d.events){const e=object(raw);events.push({id:typeof e.id==='string'?e.id:null,title:text(e.title),type:text(e.type),start:text(e.start),end:text(e.end),status:text(e.status),unique:finite(e.unique)?e.unique:null,peak:finite(e.peak)?e.peak:null,average:finite(e.average)?e.average:null,notes:text(e.notes),facts:Array.isArray(e.facts)?e.facts.map(raw=>{const f=object(raw);return{metric:text(f.metric),value:finite(f.value)?f.value:null,source:text(f.source),verification:text(f.verification),at:typeof f.at==='string'?f.at:undefined}}):[],invitationTasks:Array.isArray(e.invitationTasks)?e.invitationTasks.map(raw=>{const t=object(raw);return{task:text(t.task),status:text(t.status),department:text(t.department),scheduledAt:typeof t.scheduledAt==='string'?t.scheduledAt:undefined}}):[],doneInvites:finite(e.doneInvites)?e.doneInvites:0,allInvites:finite(e.allInvites)?e.allInvites:0});}
  days.push({date,basis:'RETAINED_STUDY',sourceAt:typeof d.sourceAt==='string'?d.sourceAt:null,contextAt:text(r.capturedAt),calendarNet:d.calendarNet,net:d.net,checks:d.checks,units:d.units,discounts:finite(d.discounts)?d.discounts:null,guestAt:typeof d.guestAt==='string'?d.guestAt:null,occupancy:finite(d.occupancy)?d.occupancy:null,guests:finite(d.guests)?d.guests:null,arrivals:finite(d.arrivals)?d.arrivals:null,taps:finite(d.taps)?d.taps:null,countries,unknownNationality:finite(d.unknownNationality)?d.unknownNationality:null,unknownCountry:finite(d.unknownCountry)?d.unknownCountry:null,roster,events,hours,referenceNet:d.net,referenceDifference:null,limitation:'Private retained study reference; not a new source confirmation.'});
 }
 return{version:1,propertyId:BAR_REPORT_PROPERTY,startDate:text(r.startDate),endDate:text(r.endDate),capturedAt:text(r.capturedAt),weatherCapturedAt:text(r.weatherCapturedAt),toolsRevision:r.toolsRevision as number,gameRevision:r.gameRevision as number,sourceSheet:text(r.sourceSheet),sourceHash:text(r.sourceHash),days};
}
export async function readBarReference():Promise<BarReference>{
 try{const fields=['version','propertyId','startDate','endDate','capturedAt','weatherCapturedAt','toolsRevision','gameRevision','sourceSheet','sourceHash','days'],document=await readSharedDocumentFields(BAR_REFERENCE_SCOPE,fields);return parseBarReference(document?.state)??EMPTY_BAR_REFERENCE;}catch{return EMPTY_BAR_REFERENCE;}
}
