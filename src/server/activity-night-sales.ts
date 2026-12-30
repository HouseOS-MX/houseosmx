import {shiftServiceDate} from '@/domain/reporting-period';
import {archivedBarReportDay} from './bar-performance-report';
import {finishedOrdersByCreation,readOvernightSales} from './bar-overnight-sales';
import {readSharedDocumentFieldsMany} from './house-store';
import type {ArchivedParrotDay} from './parrot-history-read';
import {parrotLiveScope} from './parrot-live-population';

// Match Bar Performance's 07:00 service night. Require the report's existing
// check-count and net reconciliation on both archived calendar dates.
function reconciled(day:ArchivedParrotDay|undefined,date:string){
 if(!day?.itemDetail||day.date!==date)return false;
 const checks=finishedOrdersByCreation(date,day.itemDetail);
 return !!checks&&checks.length===day.orders&&
  checks.reduce((sum,c)=>sum+Math.round(c.net*100),0)===Math.round(day.revenue*100);
}

export async function closedNightSales(archives:Map<string,ArchivedParrotDay>,dates:string[],openNight:string){
 const nights=[...new Set(dates.filter(d=>d<openNight))];
 const boundaries=nights.filter(d=>archives.has(d)).map(d=>shiftServiceDate(d,1)).filter(d=>!archives.has(d));
 // A saved overnight receipt can complete a night before the next day's full
 // archive exists. Never use it to replace a conflicting archive.
 const saved=boundaries.length?await readSharedDocumentFieldsMany(boundaries.map(parrotLiveScope),['overnightSales']).catch(()=>new Map()):new Map();
 const valid=new Map<string,boolean>();
 function confirmed(date:string){
  if(!valid.has(date))valid.set(date,reconciled(archives.get(date),date));
  return valid.get(date);
 }
 const sales=new Map<string,number>();
 for(const date of nights){
  const next=shiftServiceDate(date,1);
  if(!confirmed(date)||archives.has(next)&&!confirmed(next))continue;
  const overnight=readOvernightSales(saved.get(parrotLiveScope(next))?.state?.overnightSales,next);
  const {net}=archivedBarReportDay(date,archives,undefined,undefined,overnight);
  if(net!==null&&Number.isSafeInteger(Math.round(net*100)))sales.set(date,net);
 }
 return sales;
}
