export type BarPaceBand={hour:number;lowerQuartileShare:number;medianShare:number};

export type BarPaceModel={
  basis:"GENERAL_COMPLETED_PARROT_DAYS";
  sampleDays:number;
  firstDate:string;
  lastDate:string;
  excludedZeroDays:number;
  bands:BarPaceBand[];
};

export type BarLivePaceState="ON_PACE"|"WATCH"|"AT_RISK"|"NOT_ESTABLISHED";
export type BarClosedDayTargetState="BELOW_TARGET"|"TARGET_MET"|"NOT_APPLICABLE";

type CompletedDay={date:string;revenue:number;hourlyRevenue:Array<{hour:number;revenue:number}>};

export const MIN_GENERAL_PACE_DAYS=7;
/** Apapacho Bar Revenue Pace v1, Mexico City time. */
export const BAR_PACE_CHECKPOINT="20:00";

const round=(value:number)=>Math.round((value+Number.EPSILON)*10_000)/10_000;
const percentile=(values:number[],fraction:number)=>{
  if(!values.length)return 0;
  const sorted=[...values].sort((a,b)=>a-b),position=(sorted.length-1)*fraction,lower=Math.floor(position),upper=Math.ceil(position);
  return sorted[lower]+(sorted[upper]-sorted[lower])*(position-lower);
};

export function deriveBarPaceModel(days:CompletedDay[]):BarPaceModel|null{
  const eligible=days.filter(day=>day.revenue>0&&Number.isFinite(day.revenue));
  if(eligible.length<MIN_GENERAL_PACE_DAYS)return null;
  const dates=eligible.map(day=>day.date).sort();
  const bands=Array.from({length:24},(_,hour)=>{
    const shares=eligible.map(day=>{
      const cumulative=day.hourlyRevenue.filter(row=>row.hour<=hour).reduce((sum,row)=>sum+row.revenue,0);
      return Math.max(0,Math.min(1,cumulative/day.revenue));
    });
    return{hour,lowerQuartileShare:round(percentile(shares,.25)),medianShare:round(percentile(shares,.5))};
  });
  return{basis:"GENERAL_COMPLETED_PARROT_DAYS",sampleDays:eligible.length,firstDate:dates[0],lastDate:dates.at(-1)!,excludedZeroDays:days.length-eligible.length,bands};
}

function shareAt(model:BarPaceModel,key:"medianShare"|"lowerQuartileShare",localTime:string){
  const match=/^(\d{2}):(\d{2})/.exec(localTime);if(!match)return null;
  const hour=Number(match[1]),minute=Number(match[2]);if(hour<0||hour>23||minute<0||minute>59)return null;
  const current=model.bands.find(point=>point.hour===hour),previous=hour===0?0:model.bands.find(point=>point.hour===hour-1)?.[key]??0;
  if(!current)return null;
  return previous+(current[key]-previous)*(minute/60);
}

/** The saved curve is cumulative from midnight. The House score only counts
 * the increase since the operating day started, just like its actual sales. */
export function expectedBarRevenueSince(model:BarPaceModel,startHour:number,localTime:string,dailyTarget:number){
  const baseline=model.bands.find(b=>b.hour===startHour-1)?.medianShare;
  const current=shareAt(model,"medianShare",localTime);
  if(baseline==null||current==null||!Number.isFinite(baseline)||!Number.isFinite(current)||
     baseline<0||current>1||current<baseline)return null;
  return Math.round((current-baseline)*dailyTarget*100)/100;
}

export function evaluateBarLivePace(input:{revenue:number;localTime:string;dailyTarget:number;model:BarPaceModel|null}){
  const median=input.model?shareAt(input.model,"medianShare",input.localTime):null;
  const lower=input.model?shareAt(input.model,"lowerQuartileShare",input.localTime):null;
  if(median===null||lower===null||median<=0)return{state:"NOT_ESTABLISHED" as const,expectedRevenue:null,lowerBoundRevenue:null,variance:null};
  const expectedRevenue=input.dailyTarget*median,lowerBoundRevenue=input.dailyTarget*lower,variance=input.revenue-expectedRevenue;
  const state:BarLivePaceState=input.revenue>=expectedRevenue?"ON_PACE":input.revenue>=lowerBoundRevenue?"WATCH":"AT_RISK";
  return{state,expectedRevenue,lowerBoundRevenue,variance};
}

export function barClosedDayTargetState(status:string,revenue:number|null,dailyTarget:number):BarClosedDayTargetState{
  if(status!=="COMPLETE"||revenue===null)return"NOT_APPLICABLE";
  return revenue<dailyTarget?"BELOW_TARGET":"TARGET_MET";
}
