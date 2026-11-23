import {getSharedDocument,getSharedDocumentsRaw} from './house-store';
import {getArchivedParrotDays} from './parrot-history-read';
import {normalizeParrotSoldItems,type ParrotSoldItemsReport} from './parrot-report-items';
import {parrotLiveScope,parrotLiveIdentity} from './parrot-live-population';
import {barCalendarDate,shiftBarDate,type BarSalesContext} from '@/domain/bar-replenishment';
import {operatingWeek} from '@/domain/operating-week';

/** On-demand generation only. Existing retained archive/current population; no
 * provider loader, source refresh, polling or stock-consumption name matching. */
export async function savedMondaySales(today=barCalendarDate(),closedThrough=false):Promise<BarSalesContext>{
 const startDate=operatingWeek(today).monday,dates:string[]=[];for(let d=startDate;d<=today;d=shiftBarDate(d,1))dates.push(d);
 const [live,retained,archived]=await Promise.all([closedThrough?Promise.resolve(null):getSharedDocument(parrotLiveScope(today)),getSharedDocumentsRaw(dates.filter(d=>closedThrough||d<today).map(d=>`parrot-report-items-${d}`)),closedThrough||startDate<today?getArchivedParrotDays(startDate,closedThrough?today:shiftBarDate(today,-1),true).catch(()=>new Map()):Promise.resolve(new Map())]);
 const products=new Map<string,{name:string;category:string|null;quantity:number}>(),sourceDays:Array<{date:string;asOf:string;complete:boolean}>=[],missingDates:string[]=[];
 let units=0;
 for(const date of dates){let report:ParrotSoldItemsReport|undefined;const archive=archived.get(date);
  if(archive?.itemDetail&&archive.lastSyncAt){report=normalizeParrotSoldItems({date,asOf:archive.lastSyncAt,...archive.itemDetail,truncated:false,rateLimitRemaining:null});}
  else{const value=date===today&&!closedThrough?live?.state:retained.get(`parrot-report-items-${date}`)?.state;if(date!==today||closedThrough||parrotLiveIdentity(value,date))report=value as ParrotSoldItemsReport|undefined;}
  if(!report?.ok||report.source!=='parrot'||report.date!==date||!Array.isArray(report.items)||!Number.isFinite(Date.parse(report.asOf))||Date.parse(report.asOf)>Date.now()||(date<today||closedThrough)&&!archive&&report.sourceState!=='CLOSED'){missingDates.push(date);continue;}
  const valid=report.items.every(i=>typeof i.name==='string'&&Number.isFinite(i.quantity)&&i.quantity>=0);if(!valid){missingDates.push(date);continue;}
  sourceDays.push({date,asOf:report.asOf,complete:report.coverage?.itemsComplete===true&&report.coverage.truncated===false});
  for(const item of report.items){const key=JSON.stringify([item.name,item.category]);const row=products.get(key)||{name:item.name,category:item.category,quantity:0};row.quantity+=item.quantity;units+=item.quantity;products.set(key,row);}
 }
 return{startDate,endDate:today,confirmedDays:sourceDays.filter(d=>d.complete).length,requiredDays:dates.length,units:sourceDays.length?units:null,asOf:sourceDays.length?sourceDays.map(d=>d.asOf).sort()[0]:null,products:[...products.values()].sort((a,b)=>b.quantity-a.quantity||a.name.localeCompare(b.name)),sourceDays,missingDates,consumption:'UNAVAILABLE',warning:'POS products sold are not supply consumption. Missing: an evidenced effective product/variant recipe → canonical supply UUID and ingredient quantity/unit. Saved review product totals do not retain that link. Presentation-to-recipe multipliers alone cannot establish that join. Supply depletion and replacement quantities from sales are unavailable. PAR remains an independent estimate; current stock already reflects sales and is not reduced twice.'};
}
