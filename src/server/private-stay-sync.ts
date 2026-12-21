import {cloudbedsAccommodationTypeGroups} from '@/config/integrations/cloudbeds-apapacho';
import type {AccommodationPerformance} from '@/domain/accommodation-performance';
import {moneyCalendarDate,priorMoneyDate} from '@/domain/overview-money';
import {privateLedger,privateProperty,type StayCharges} from '@/domain/private-stay-rate';
import {readCanonicalDataMany,type CanonicalResult} from './canonical-data';
import {readConfirmedLedgerCollections} from './cloudbeds-collections';
import {cloudbedsBudgetOpen} from './cloudbeds-request';
import {getSharedDocumentRaw,saveSharedDocument,savedAccommodationDates} from './house-store';
import {liveSourceRefreshAllowed} from './live-source-policy';
import {stayScope} from './private-stay-rate';

const roomNames=cloudbedsAccommodationTypeGroups.PRIVATE.map(name=>'room rate - '+name.toLowerCase());
const key=(date:string)=>'accommodation-report-v2-'+date+'-'+date;

// Use only original room postings. Rate-plan discounts are embedded in 1000.
// Exclude taxes, adjustments, routed copies, deposits and reversals. The complete
// service-date reader checks pagination, property, currency and service date.
export function privatePostings(rows:Record<string,unknown>[],sold:number):StayCharges|null{
  const ids=new Set<string>(),nights=new Set<string>();
  let cents=0,count=0;
  for(const row of rows){
    if(String(row.internalTransactionCode??row.internal_code??row.internalCode)!=='1000'||row.routedFrom||row.routed_from)continue;
    const description=String(row.description??'').trim().toLowerCase();
    if(!roomNames.some(n=>description===n||description.startsWith(n+' (')&&description.endsWith(')')))continue;
    const id=String(row.id??row.transactionId??row.transaction_id??'').trim();
    const night=String(row.subSourceId??row.sub_source_id??'').trim();
    const amount=Number(row.amount),minor=Math.round(amount*100);
    if(!id||ids.has(id)||night&&nights.has(night)||Number(row.quantity??1)!==1||
       row.amount==null||String(row.amount).trim()===''||amount<0||!Number.isSafeInteger(minor)||Math.abs(amount*100-minor)>0.00001)return null;
    ids.add(id);
    if(night)nights.add(night);
    count++;
    cents+=minor;
  }
  return count===sold&&Number.isSafeInteger(cents)?{sold,cents}:null;
}

function confirmedSold(date:string,row:CanonicalResult<AccommodationPerformance>|undefined,now:number){
  const m=row?.data;
  const closed=(at:string|null)=>!!at&&Date.parse(at)>=Date.parse(date+'T00:00:00-06:00')+86400000&&Date.parse(at)<=now;
  if(row?.sync.scope!=='canonical:'+privateProperty+':'+key(date)||row.sync.source!=='CLOUDBEDS_FILTERED_REPORT_110'||
     row.sync.serviceDate!==date||!closed(row.sync.syncedAt)||m?.schemaVersion!==2||m.reportId!==110||
     m.propertyId!==privateProperty||m.currency!=='MXN'||m.startDate!==date||m.endDate!==date||
     m.serviceState!=='CLOSED'||m.completeness!=='COMPLETE'||m.freshness!=='CURRENT'||!closed(m.asOf))return null;
  const sold=m.private?.roomsSold,capacity=m.private?.sourceCapacity;
  return sold!=null&&Number.isSafeInteger(sold)&&sold>=0&&capacity!=null&&sold<=capacity?sold:null;
}

// Inside the existing Cloudbeds lease only. Yesterday shares the collections
// read. Retry older missing nights in small rotating batches without rewriting
// verified history. An unavailable day never stands in for another date.
export async function syncPrivateStayRates(today:string,now=Date.now()){
  const allowed=()=>liveSourceRefreshAllowed('CLOUDBEDS',privateProperty)&&cloudbedsBudgetOpen();
  if(!allowed()||today!==moneyCalendarDate(now)||now<Date.parse(today+'T07:00:00-06:00'))return;
  const doc=await getSharedDocumentRaw(stayScope);
  const ledger=doc?privateLedger(doc.state,today):new Map<string,StayCharges>();
  if(!ledger||doc&&doc.scope!==stayScope)throw Error('Invalid private pricing history');
  const yesterday=priorMoneyDate(today);
  const dates=ledger.has(yesterday)?[]:[yesterday];
  const older=(await savedAccommodationDates().catch(()=>[] as string[])).filter(d=>d<yesterday&&!ledger.has(d));
  if(older.length){
    const offset=Math.floor(now/300000)%older.length;
    dates.push(...older.slice(offset).concat(older.slice(0,offset)).slice(0,2));
  }
  if(!dates.length)return;
  const records=await readCanonicalDataMany<AccommodationPerformance>(dates.map(key),privateProperty);
  const days=[...ledger].map(([d,v])=>[d,v.sold,v.cents]);
  const added:string[]=[],unconfirmed:string[]=[];
  for(const date of dates){
    if(!allowed())break;
    const sold=confirmedSold(date,records.get(key(date)),now);
    if(sold===null){unconfirmed.push(date);continue;}
    const charges=await readConfirmedLedgerCollections(date).then(v=>privatePostings(v.rows,sold)).catch(()=>null);
    if(!charges){unconfirmed.push(date);continue;}
    days.push([date,charges.sold,charges.cents]);
    added.push(date);
  }
  if(added.length){
    days.sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
    const state={version:1,propertyId:privateProperty,basis:'CLOUDBEDS_1000_STAY_DATE',currency:'MXN',days};
    if(!privateLedger(state,today)||!allowed())throw Error('Private pricing commit unavailable');
    const saved=await saveSharedDocument(stayScope,state,doc?.revision??0,'houseos-cloudbeds-private-v1');
    if(!saved.ok)throw Error('Private pricing changed during collection');
  }
  return {added,unconfirmed};
}
