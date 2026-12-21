import {operatingDateFor} from '@/domain/operating-day';
import {operatingWeek} from '@/domain/operating-week';
import {barCalendarDate,shiftBarDate,type BarSalesContext} from '@/domain/bar-replenishment';
import {sumSoldProducts,type SoldProduct} from '@/domain/bar-weekly-replacement';
import {getArchivedParrotDays} from './parrot-history-read';
import {getSharedDocument} from './house-store';
import {parrotLiveScope,parrotLiveIdentity} from './parrot-live-population';
import {readOvernightSales} from './bar-overnight-sales';
import {serviceProductParts} from './bar-service-products';

export async function savedServiceWeek(endServiceDate=operatingDateFor(),now=new Date()):Promise<BarSalesContext>{
 const startDate=operatingWeek(endServiceDate).monday,today=barCalendarDate(now);
 const following=shiftBarDate(endServiceDate,1),last=following<today?following:today;
 if(endServiceDate>operatingDateFor(now))throw new Error('The sales week has not finished.');
 const [archives,current]=await Promise.all([
  getArchivedParrotDays(startDate,last===today?shiftBarDate(today,-1):last,true),
  last===today?getSharedDocument(parrotLiveScope(today)):null
 ]);
 const saved=current?.state as {asOf:string;serviceProducts?:ReturnType<typeof serviceProductParts>;overnightSales?:unknown;coverage?:{itemsComplete:boolean;truncated:boolean}}|undefined;
 const products:SoldProduct[]=[],sourceDays:NonNullable<BarSalesContext['sourceDays']>=[],missingDates:string[]=[];
 for(let date=startDate;date<=last;date=shiftBarDate(date,1)){
  const archive=archives.get(date);
  let parts=archive?.itemDetail?serviceProductParts(date,archive.itemDetail):null;
  let asOf=archive?.lastSyncAt;
  if(date===today&&saved&&parrotLiveIdentity(saved,today)&&saved.coverage?.itemsComplete&&!saved.coverage.truncated&&Date.parse(saved.asOf)<=now.getTime()){
   const closedEarly=date!==following||endServiceDate===operatingDateFor(now)||readOvernightSales(saved.overnightSales,date);
   if(closedEarly){parts=saved.serviceProducts??null;asOf=saved.asOf;}
  }
  if(!parts||!asOf){missingDates.push(date);continue;}
  if(date!==startDate)products.push(...parts.early);
  if(date!==following)products.push(...parts.late);
  sourceDays.push({date,asOf,complete:true});
 }
 const totals=sumSoldProducts(products);
 return {startDate,endDate:endServiceDate,products:totals,sourceDays,missingDates,
  confirmedDays:sourceDays.length,requiredDays:sourceDays.length+missingDates.length,
  units:sourceDays.length?totals.reduce((n,p)=>n+p.quantity,0):null,
  asOf:sourceDays.at(-1)?.asOf??null,
  warning:'Alcohol without a confirmed sales-to-supply conversion is excluded.'};
}
let current:{key:string;expires:number;value:Promise<BarSalesContext>}|undefined;
export function currentServiceWeek(now=new Date()){
 const end=operatingDateFor(now),key=end+'|'+barCalendarDate(now);
 if(current?.key===key&&current.expires>now.getTime())return current.value;
 const value=savedServiceWeek(end,now);
 current={key,expires:now.getTime()+60000,value};
 value.catch(()=>{if(current?.value===value)current=undefined;});
 return value;
}
