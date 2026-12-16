import {getSharedDocumentsRaw,type SharedDocument} from './house-store';
import {savedLedgerView} from './overview-money';
import {moneyDomain} from '@/domain/overview-money';
import type {HistoricalRevenueField,OverviewSavedManagement} from '@/domain/overview-historical-revenue';

const PROPERTY=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const CURRENCY=(process.env.HOUSEOS_PROPERTY_CURRENCY||'MXN').trim().toUpperCase();
const record=(value:unknown):Record<string,unknown>|null=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const number=(value:unknown)=>finite(value)?value:null;
type Snapshot={data:Record<string,unknown>;at:string;source:string};
function snapshot(document:SharedDocument|undefined,domain:string,date:string,now:number):Snapshot|null{
 const state=record(document?.state),data=record(state?.data),at=state?.syncedAt;
 if(document?.scope!==`canonical:${PROPERTY}:${domain}`||state?.schemaVersion!==1||state.propertyId!==PROPERTY||state.domain!==domain||state.serviceDate!==date||!data||typeof at!=='string'||!Number.isFinite(Date.parse(at))||Date.parse(at)>now)return null;
 return{data,at,source:typeof state.source==='string'?state.source:''};
}
const unavailable=(reason:string):HistoricalRevenueField=>({value:null,snapshotAt:null,state:'UNAVAILABLE',source:null,partial:true,reason});

/** Overview's existing authorized management GET only. No canonical loader,
 * producer capability, provider request or write is reachable from this read. */
export async function getOverviewSavedManagement():Promise<OverviewSavedManagement>{
 const now=Date.now(),today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
 const date=new Date(Date.parse(today+'T00:00:00Z')-86_400_000).toISOString().slice(0,10);
 const domains=['management',`reporting-${date}`,`financial-daily-${date}`,moneyDomain(date)],scope=(domain:string)=>`canonical:${PROPERTY}:${domain}`;
 const documents=await getSharedDocumentsRaw(domains.map(scope));
 const management=snapshot(documents.get(scope('management')),'management',today,now);
 const validManagement=management&&management.source==='CLOUDBEDS_MANAGEMENT'&&record(management.data.today)?.date===today&&management.data.currency===CURRENCY&&now-Date.parse(management.at)<=30*60_000?management:null;
 const savedDay=record(validManagement?.data.yesterday),day=savedDay?.date===date?savedDay:null;
 const report=snapshot(documents.get(scope(`reporting-${date}`)),`reporting-${date}`,date,now);
 const fact=snapshot(documents.get(scope(`financial-daily-${date}`)),`financial-daily-${date}`,date,now);
 const close=Date.parse(today+'T00:00:00-06:00');
 const reportValid=report&&report.source==='CLOUDBEDS_REPORTING'&&report.data.date===date&&report.data.source==='CLOUDBEDS_DAILY_FINANCIAL'&&['LIVE','PARTIAL'].includes(String(report.data.status))&&Date.parse(report.at)>=close;
 const factSource=record(record(fact?.data.sources)?.cloudbeds);
 const factValid=fact&&fact.source==='CLOUDBEDS_DAILY_FINANCIAL+PARROT_POS'&&fact.data.schemaVersion===1&&fact.data.date===date&&record(fact.data.property)?.id===PROPERTY&&fact.data.currency===CURRENCY&&['LIVE','PARTIAL'].includes(String(factSource?.status))&&Date.parse(fact.at)>=close;
 const field=(key:'roomRevenue'|'totalRevenue'):HistoricalRevenueField=>{
  const candidates:HistoricalRevenueField[]=[];
  const reportValue=record(report?.data.today)?.[key];
  if(reportValid&&finite(reportValue))candidates.push({value:reportValue,snapshotAt:report!.at,state:'CONFIRMED',source:'DAILY_FINANCIAL_REPORT',partial:report!.data.status!=='LIVE',reason:''});
  const factValue=record(fact?.data.revenue)?.[key==='totalRevenue'?'cloudbedsReportedTotalRevenue':'roomRevenue'];
  if(factValid&&finite(factValue))candidates.push({value:factValue,snapshotAt:fact!.at,state:'RETAINED',source:'DAILY_FINANCIAL_FACT',partial:fact!.data.completeness!=='COMPLETE'||factSource?.status!=='LIVE',reason:''});
  candidates.sort((a,b)=>Date.parse(b.snapshotAt!)-Date.parse(a.snapshotAt!));
  const best=candidates.find(c=>c.source==='DAILY_FINANCIAL_REPORT'&&!c.partial&&c.value===candidates[0]?.value)??candidates[0],existing=day?.[key];
  // Never overwrite an existing management value with older, different evidence.
  // A management composite clock alone cannot certify that historical field.
  if(finite(existing)&&(!best||best.value!==existing&&Date.parse(best.snapshotAt!)<Date.parse(validManagement!.at)))return{value:existing,snapshotAt:null,state:'UNQUALIFIED',source:'MANAGEMENT',partial:true,reason:'Original field confirmation unavailable.'};
  if(best)return best;
  return unavailable(report?.data.status==='UNAVAILABLE'?'Saved dated report is unavailable; no confirmed same-date historical value is available.':'No confirmed same-date historical value is available.');
 };
 const roomRevenue=field('roomRevenue'),totalRevenue=field('totalRevenue');
 return{ok:true,currency:CURRENCY,yesterday:{date,status:typeof day?.status==='string'?day.status:'UNAVAILABLE',
  occupancyPct:number(day?.occupancyPct),adr:number(day?.adr),revpar:number(day?.revpar),collected:number(day?.collected),refunds:number(day?.refunds),roomRevenue:roomRevenue.value,totalRevenue:totalRevenue.value},
  historicalRevenue:{roomRevenue,totalRevenue},
  ...(documents.has(scope(moneyDomain(date)))?{historicalCollections:savedLedgerView(documents.get(scope(moneyDomain(date))),date)}:{}),
  // The source-level clock still belongs to management only. Revenue uses its
  // own per-field clock; an expired management source revives no other fields.
  sync:{syncedAt:validManagement?.at??null,freshness:validManagement&&now-Date.parse(validManagement.at)<=5*60_000?'LIVE':'STALE',...(!validManagement?{staleReason:'Current management source unavailable or expired. Historical revenue is separately qualified.'}:{})}};
}
