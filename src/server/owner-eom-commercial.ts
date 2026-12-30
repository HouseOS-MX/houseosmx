import {accommodationPerformanceValues,aggregateAccommodationPeriod,type AccommodationPerformance} from '@/domain/accommodation-performance';
import {barDailyGoal,barPeriodGoal} from '@/domain/bar-goals';
import {BAR_REPORT_PROPERTY as property} from '@/domain/bar-performance-access';
import type {DailyFinancialFact} from '@/domain/financial';
import {HOUSE_OCCUPANCY_TARGET as target} from '@/domain/house-day-score';
import {localDate} from '@/domain/house-scorecard';
import {missingMetric,mxn,type EomContext,type EomMetric,type EomRecommendation,type EomSection} from '@/domain/owner-eom';
import {applyStayCharges,pricedAccommodation,type PrivateLedger} from '@/domain/private-stay-rate';
import {readCanonicalDataMany,type CanonicalResult} from './canonical-data';
import {closedDayPicture} from './overview-closed-day';
import {savedStayLedger} from './private-stay-rate';

const dailyKey=(date:string)=>'financial-daily-'+date;
const roomKey=(from:string,to=from)=>'accommodation-report-v2-'+from+'-'+to;
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const cents=(x:number)=>Math.round(x*100);
const validAmount=(x:unknown):x is number=>finite(x)&&Number.isSafeInteger(cents(x));
const validCount=(x:unknown):x is number=>finite(x)&&Number.isSafeInteger(x)&&x>=0;
const validPct=(x:unknown):x is number=>finite(x)&&x>=0&&x<=100;
const pct=(x:number)=>x.toFixed(1)+'%';
const count=(x:number)=>x.toLocaleString('en-US');
function sum(values:number[]){
  const total=values.reduce((n,x)=>n+cents(x),0);
  if(!Number.isSafeInteger(total))throw Error('Invalid monthly total');
  return total/100;
}
type Records=Map<string,CanonicalResult<unknown>>|null;

function recorded(rows:Records,key:string,source:string,from:string,to:string,now:Date){
  const row=rows?.get(key),sync=row?.sync;
  const close=Date.parse(to+'T00:00:00-06:00')+86_400_000;
  const closed=(at?:string|null)=>!!at&&Date.parse(at)>=close&&Date.parse(at)<=now.getTime();
  if(!sync||sync.domain!==key||sync.scope!=='canonical:'+property+':'+key||
    sync.serviceDate!==from||sync.source!==source||!closed(sync.syncedAt))return null;
  const data=row?.data as {asOf?:string}|undefined;
  return closed(data?.asOf)&&Date.parse(data!.asOf!)<=Date.parse(sync.syncedAt!)?data:null;
}

function daily(rows:Records,date:string,now:Date){
  const data=recorded(rows,dailyKey(date),'CLOUDBEDS_DAILY_FINANCIAL+PARROT_POS',date,date,now) as DailyFinancialFact|null;
  const fact=data?.schemaVersion===1&&data.property?.id===property&&data.date===date&&data.currency==='MXN'?data:null;
  const rooms=fact?.sources?.cloudbeds?.status==='LIVE'&&validAmount(fact.revenue?.roomRevenue)?fact.revenue.roomRevenue:null;
  const pos=fact?.sources?.parrot;
  const sales=pos?.status==='LIVE'&&pos.basis==='CLOSED_DAY_ARCHIVE'&&pos.sourceState==='CLOSED'&&
    validAmount(fact?.revenue?.barRevenue)?fact.revenue.barRevenue:null;
  const occupancy=closedDayPicture(date,property,rows,now).data?.occupancyPct??
    (rooms!==null?fact?.rooms?.occupancyPct:null);
  const verified=rooms!==null&&sales!==null&&fact?.completeness==='COMPLETE'&&
    validAmount(fact.revenue.houseRevenue)&&cents(fact.revenue.houseRevenue)===cents(rooms)+cents(sales);
  return {date,rooms,sales,verified,bar:sales===null?null:fact?.bar,occupancy:validPct(occupancy)?occupancy:null};
}
type Day=ReturnType<typeof daily>;

// The financial statement uses calendar dates. Event nights and Cloudbeds item
// totals overlap these sales and must never be added to them.
function revenue(days:Day[],unreadable:boolean):EomSection{
  const total=days.length;
  const rooms=days.map(d=>d.rooms).filter(finite),bar=days.map(d=>d.sales).filter(finite);
  const paired=days.flatMap(d=>d.verified&&d.rooms!==null&&d.sales!==null?[(cents(d.rooms)+cents(d.sales))/100]:[]);
  const complete=paired.length===total;
  function amount(label:string,values:number[],share=false):EomMetric{
    const coverage=values.length+'/'+total+' closed dates';
    if(values.length!==total)return missingMetric(label,unreadable?'Financial records unavailable':coverage);
    return {label,value:mxn(sum(values)),note:share&&complete&&sum(paired)>0?pct(sum(values)*100/sum(paired))+' of revenue':coverage};
  }
  return {id:'revenue',title:'Revenue',headline:amount('House revenue',paired),
    metrics:[amount('Accommodation',rooms,true),amount('Net bar sales',bar,true)],
    source:'Financial Report · Cloudbeds room revenue plus Parrot net sales by Mexico City calendar date.',
    recommendations:!unreadable&&!complete&&(rooms.length||bar.length)?[{
      finding:'Sales coverage is incomplete.',
      evidence:paired.length+' of '+total+' dates had complete, reconciled room and bar revenue.',
      impact:'The full month’s revenue cannot be confirmed.',
      action:'Reconcile missing or inconsistent amounts against the daily financial records.'
    }]:[]};
}

function accommodation(ctx:EomContext,rows:Records,ledger:PrivateLedger|null,days:Day[]):EomSection{
  const {dates,from,to,now}=ctx;
  function filtered(start:string,end=start){
    const m=recorded(rows,roomKey(start,end),'CLOUDBEDS_FILTERED_REPORT_110',start,end,now) as AccommodationPerformance|null;
    if(m?.propertyId!==property||m.startDate!==start||m.endDate!==end||m.currency!=='MXN'||m.schemaVersion!==2||
      m.reportId!==110||m.serviceState!=='CLOSED'||m.completeness!=='COMPLETE'||m.freshness!=='CURRENT'||
      !m.dorm||!m.private||!Array.isArray(m.issues)||m.issues.some(i=>i?.code==='FILTERED_RATE_MISMATCH')||
      !validAmount(m.dorm.revenue)||!validAmount(m.private.revenue)||
      !validPct(m.dorm.occupancyPct)||!validPct(m.private.occupancyPct)||
      !validCount(m.dorm.soldAccommodations)||!validCount(m.private.roomsSold))return null;
    return pricedAccommodation(m,ledger);
  }
  const filteredDays=dates.map(d=>filtered(d)).filter((m):m is AccommodationPerformance=>!!m);
  const savedMonth=filtered(from,to);
  // An equal monthly count can still conceal mismatched individual stay dates.
  const month=savedMonth&&filteredDays.some(row=>!row.private.stay)?applyStayCharges(savedMonth,null)
    : savedMonth??(filteredDays.length===dates.length?aggregateAccommodationPeriod(filteredDays,from,to):null);
  const values=accommodationPerformanceValues(month);
  const coverage=rows?filteredDays.length+'/'+dates.length+' daily room breakdowns':'Room breakdown unavailable';
  const occupied=days.map(d=>d.occupancy).filter(finite);
  const low=occupied.filter(x=>x<target).length;
  const occ='Average daily occupancy';
  const headline=occupied.length?{label:occ,value:pct(occupied.reduce((a,b)=>a+b)/occupied.length),
    note:low+' of '+occupied.length+' days below '+target+'%'+(occupied.length===dates.length?'':' · '+occupied.length+'/'+dates.length+' covered'),
    partial:occupied.length!==dates.length}:missingMetric(occ,'No verified occupancy dates.');
  const price=(label:string,rate:number|null,available:number|null,unit:string):EomMetric=>
    finite(rate)?{label,value:mxn(rate),note:finite(available)?mxn(available)+' per available '+unit:'Capacity unconfirmed',partial:!finite(available)}:
      missingMetric(label,!month?coverage:unit==='room'?'Requires matched stay charges for all dates':'No verified bed rate');
  const metrics:EomMetric[]=[
    finite(values.dormOccupancy)?{label:'Dorm occupancy',value:pct(values.dormOccupancy),note:count(month!.dorm.soldAccommodations!)+' bed-nights sold'}:missingMetric('Dorm occupancy',month?'Capacity unconfirmed':coverage),
    price('Average bed rate',values.dormAbr,values.dormRevPab,'bed'),
    finite(values.privateOccupancy)?{label:'Private occupancy',value:pct(values.privateOccupancy),note:count(month!.private.roomsSold!)+' room-nights sold'}:missingMetric('Private occupancy',month?'Capacity unconfirmed':coverage),
    price('Average room rate',values.privateAdr,values.privateRevpar,'room')
  ];
  const recommendations:EomRecommendation[]=[];
  if(month&&finite(month.dorm.revenue)&&finite(month.private.revenue)){
    metrics.push({label:'Dorm revenue',value:mxn(month.dorm.revenue)},{label:'Private revenue',value:mxn(month.private.revenue)});
    const roomSales=days.map(d=>d.rooms).filter(finite);
    const difference=cents(sum(roomSales))-cents(month.dorm.revenue)-cents(month.private.revenue);
    if(roomSales.length===dates.length&&difference){
      const evidence='The room breakdown is '+mxn(Math.abs(difference)/100)+(difference>0?' below':' above')+' the Financial Report.';
      metrics.push({label:'Room reconciliation',value:mxn(Math.abs(difference)/100),note:evidence,partial:true});
      recommendations.push({finding:'Room revenue differs between reports.',evidence,
        impact:'The room categories do not fully explain accommodation revenue.',
        action:'Check Cloudbeds room type filters and stay-date adjustments against the daily report.'});
    }
  }
  if(occupied.length===dates.length&&low>0){
    const lowest=Math.min(...occupied),date=days[occupied.indexOf(lowest)].date;
    recommendations.push({
      finding:'Occupancy missed the daily target.',
      evidence:low+' of '+occupied.length+' days below '+target+'%.',
      impact:'Occupancy reached a low of '+pct(lowest)+' on '+date+'.',
      action:'Check dorm and private rates and availability for the lowest occupancy dates.'
    });
  }
  return {id:'rooms',title:'Accommodation',headline,metrics,recommendations,
    source:'Cloudbeds · Daily house occupancy and stay-date room breakdown. Private rates use verified nightly charges.'};
}

function bar(ctx:EomContext,days:Day[],nights:ReadonlyMap<string,number>|null):EomSection{
  const sales=days.map(d=>d.sales).filter(finite);
  const total=days.length,complete=sales.length===total;
  const headline=complete?{label:'Net bar sales',value:mxn(sum(sales)),note:mxn(sum(sales)/total)+' per calendar day'}:
    missingMetric('Net bar sales',sales.length+'/'+total+' closed dates');
  function detail(key:'orders'|'itemsSold'|'discounts'|'grossSales'){
    const values=days.map(d=>d.bar?.[key]).filter(finite);
    return values.length===total&&values.every(key==='orders'||key==='itemsSold'?validCount:validAmount)?sum(values):null;
  }
  const orders=detail('orders'),items=detail('itemsSold'),discounts=detail('discounts'),gross=detail('grossSales');
  const known=ctx.dates.filter(date=>validAmount(nights?.get(date)));
  const goal=barPeriodGoal(ctx.dates),nightSales=sum(known.map(date=>nights!.get(date)!));
  const met=known.filter(d=>nights!.get(d)!>=barDailyGoal(d)).length;
  const metrics:EomMetric[]=[
    orders===null?missingMetric('Finished checks'):{label:'Finished checks',value:count(orders)},
    orders?{label:'Average check',value:mxn(sum(sales)/orders)}:missingMetric('Average check'),
    items===null?missingMetric('Units sold'):{label:'Units sold',value:count(items)},
    discounts===null?missingMetric('Discounts'):{label:'Discounts',value:mxn(discounts),
      note:gross!==null&&gross>0?pct(discounts*100/gross)+' of gross sales':undefined},
    known.length===total?{label:'Service-night sales',value:mxn(nightSales),note:'Goal '+mxn(goal)}:
      missingMetric('Service-night sales',known.length+'/'+total+' verified nights'),
    known.length===total?{label:'Nights at goal',value:met+' / '+total,note:pct(nightSales*100/goal)+' of total goal'}:missingMetric('Nights at goal')
  ];
  const recommendations:EomRecommendation[]=[];
  if(known.length===total&&cents(nightSales)<cents(goal)){
    const gap=(date:string)=>cents(barDailyGoal(date))-cents(nights!.get(date)!);
    const worst=known.reduce((a,b)=>gap(a)>=gap(b)?a:b);
    recommendations.push({
      finding:'Bar sales fell short of the service-night goal.',
      evidence:mxn(nightSales)+' in sales against '+mxn(goal)+' across '+total+' nights.',
      impact:mxn((cents(goal)-cents(nightSales))/100)+' below goal. The largest shortfall was '+mxn(gap(worst)/100)+' on '+worst+'.',
      action:'Review that night’s check count, discounts and average spend in Bar Performance.'
    });
  }
  return {id:'bar',title:'Bar',headline,metrics,recommendations,
    source:'Parrot · Calendar sales count once in revenue. Goals use separate 7 am to 7 am service nights.'};
}

export async function ownerCommercial(ctx:EomContext):Promise<EomSection[]>{
  const {dates,from,to,now}=ctx;
  // Bound each canonical read below 80 domains. A missing category feed must
  // not erase valid commercial totals, or vice versa.
  const [records,categories,ledger,nights]=await Promise.all([
    readCanonicalDataMany<unknown>(dates.flatMap(d=>[dailyKey(d),'reporting-'+d]),property).catch(()=>null),
    readCanonicalDataMany<unknown>([...dates.map(d=>roomKey(d)),roomKey(from,to)],property).catch(()=>null),
    savedStayLedger(localDate(now)),
    ctx.nights.catch(()=>null)
  ]);
  const days=dates.map(d=>daily(records,d,now));
  return [revenue(days,!records),accommodation(ctx,categories,ledger,days),bar(ctx,days,nights)];
}
