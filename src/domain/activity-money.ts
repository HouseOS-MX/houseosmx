import {eligibleAverageGuestSpendFact} from './event-average-guest-spend';
import {validDay} from './event-board';
import {validMoney} from './payment-budget';
import type {CalendarEvent,EventActualFact,EventPlan,EventSuccessMeasure} from './tools';

export type ActivityMoney={
  status:'RECORDED'|'NO_RESULTS'|'AMBIGUOUS';
  eventRevenue:number|null;
  commissionAmount:number|null;
  netAfterCommission:number|null;
  eventBarRevenue:number|null;
  barSalesBasis:NonNullable<EventActualFact['revenueSalesBasis']>|null;
  spotsSold:number|null;
  ticketPrice:number|null;
  totalRevenue:number|null;
  actualCosts:number|null;
  profit:number|null;
  profitBasis:'RECORDED'|'CALCULATED'|null;
};

// These are occurrence totals, not additional accounting entries. Costs
// include the commission. Neither tickets sold nor scheduled Bar windows
// prove event income, and a monthly P&L cannot establish occurrence costs.
export const activityMoneyLabels={
  totalRevenue:'Total event revenue',
  actualCosts:'Total event costs',
  profit:'Event profit',
} as const;

const empty=(status:ActivityMoney['status']):ActivityMoney=>({
  status,eventRevenue:null,commissionAmount:null,netAfterCommission:null,
  eventBarRevenue:null,barSalesBasis:null,spotsSold:null,ticketPrice:null,
  totalRevenue:null,actualCosts:null,profit:null,profitBasis:null,
});
const cents=(n:number)=>Math.round(n*100);
const amount=(value:unknown)=>validMoney(value,true)?cents(value)/100:null;
const text=(value:unknown)=>typeof value==='string'?value.trim():'';
const label=(value:unknown)=>text(value).toLowerCase();
const timestamp=(value:unknown)=>typeof value==='string'&&validDay(value.slice(0,10))&&
  /^20\d{2}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&
  Number.isFinite(Date.parse(value));

// Event Builder saves Manual observation + Event occurrence explicitly.
// Event Command stamps the Actual, actor, source and time independently of
// the target. An older unspecified scope or a named budget is insufficient.
function verifiedActual(m:EventSuccessMeasure,signed:boolean){
  if(m.metric!=='manual'||m.measurementScope!=='OCCURRENCE'||label(m.unit)!=='mxn'||
    m.numerator!==undefined||m.denominator!==undefined||m.actualVerification!=='VERIFIED_MANUAL'||
    !text(m.actualActor)||!text(m.actualSource)||!timestamp(m.actualRecordedAt))return null;
  if(signed&&typeof m.actual==='number'&&m.actual<0&&validMoney(-m.actual,true))return -cents(-m.actual)/100;
  return amount(m.actual);
}

function totals(rows:EventSuccessMeasure[],commission:number|null){
  let conflict=false;
  function read(key:keyof typeof activityMoneyLabels){
    const matches=rows.filter(m=>label(m?.name)===label(activityMoneyLabels[key]));
    if(!matches.length)return null;
    const m=matches[0];
    if(matches.length!==1||!text(m.id)||rows.filter(row=>row?.id===m.id).length!==1){
      conflict=true;
      return null;
    }
    return verifiedActual(m,key==='profit');
  }
  const totalRevenue=read('totalRevenue'),actualCosts=read('actualCosts'),reported=read('profit');
  const calculated=totalRevenue!==null&&actualCosts!==null?(cents(totalRevenue)-cents(actualCosts))/100:null;
  // Never choose between inconsistent figures or deduct the commission a
  // second time. Known commission is a lower bound on all-in event costs.
  if(actualCosts!==null&&commission!==null&&actualCosts<commission)conflict=true;
  if(reported!==null&&(
    (calculated!==null&&calculated!==reported)||
    (totalRevenue!==null&&cents(reported)>cents(totalRevenue)-cents(commission??0))||
    (actualCosts!==null&&reported< -actualCosts)
  ))conflict=true;
  const profit=conflict?null:reported??calculated;
  const profitBasis:ActivityMoney['profitBasis']=profit===null?null:reported!==null?'RECORDED':'CALCULATED';
  return {totalRevenue,actualCosts,profit,profitBasis,conflict};
}

export function activityMoney(event:CalendarEvent,plans:readonly EventPlan[]):ActivityMoney{
  if(!text(event.id))return empty('AMBIGUOUS');
  if(event.status!=='PUBLISHED'||event.briefArchive||event.recurrenceArchived||
    (event.type!=='ACTIVITY'&&event.type!=='EVENT'))return empty('NO_RESULTS');
  const matches=plans.filter(p=>p.eventId===event.id);
  if(!matches.length)return empty('NO_RESULTS');
  const plan=matches[0];
  if(matches.length!==1||!text(plan.id)||plans.some(p=>p!==plan&&p.id===plan.id))return empty('AMBIGUOUS');
  if(plan.status==='ARCHIVED')return empty('NO_RESULTS');
  if(plan.successMeasures!==undefined&&!Array.isArray(plan.successMeasures))return empty('AMBIGUOUS');
  const p=plan.performance??{};
  // Follow eventPerformanceRows for legacy general income. Keep its net
  // distinct from verified totals and event-attributed Bar revenue.
  const eventRevenue=amount(p.eventRevenue),commissionAmount=amount(p.commissionAmount);
  const netAfterCommission=eventRevenue!==null&&commissionAmount!==null
    ?(cents(eventRevenue)-cents(commissionAmount))/100:null;
  const attributed=p.facts?.EVENT_ATTRIBUTED_BAR_REVENUE;
  const eventBarRevenue=attributed&&typeof attributed.source==='string'&&timestamp(attributed.recordedAt)&&
    (attributed.verification!=='VERIFIED_MANUAL'||typeof attributed.actor==='string')&&eligibleAverageGuestSpendFact(attributed)
    ?amount(attributed.value):null;
  const basis=attributed?.revenueSalesBasis;
  const barSalesBasis=eventBarRevenue!==null&&(basis==='NET_FINISHED_ORDER_SALES'||basis==='GROSS_BEFORE_DISCOUNTS')?basis:null;
  const spotsSold=p.spotsSold!==undefined&&Number.isSafeInteger(p.spotsSold)&&p.spotsSold>=0?p.spotsSold:null;
  const ticketPrice=amount(p.ticketPrice);
  const {conflict,...results}=totals(plan.successMeasures??[],commissionAmount);
  const recorded=[eventRevenue,commissionAmount,eventBarRevenue,spotsSold,ticketPrice,
    results.totalRevenue,results.actualCosts,results.profit].some(n=>n!==null);
  return {status:conflict?'AMBIGUOUS':recorded?'RECORDED':'NO_RESULTS',eventRevenue,commissionAmount,netAfterCommission,
    eventBarRevenue,barSalesBasis,spotsSold,ticketPrice,...results};
}
