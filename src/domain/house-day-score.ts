/** The first full Apapacho operating day on the new scorecard. */
export const HOUSE_SCORE_START='2026-12-28';
export const HOUSE_OCCUPANCY_TARGET=90;
export function houseOccupancyCredit(pct:number){
  if(!Number.isFinite(pct)||pct<0||pct>100)throw Error('Invalid occupancy percentage');
  return Math.min(1,pct/HOUSE_OCCUPANCY_TARGET);
}
export const HOUSE_SCORE_WEIGHTS={Rooms:25,Bar:20,'Front Desk':15,Activities:10,Social:10,Operations:20} as const;
export type HouseScoreInput={
  area:Exclude<keyof typeof HOUSE_SCORE_WEIGHTS,'Social'>;
  key:string;label:string;detail:string;
  /** Number of scheduled preflights, independent of how many are due. */
  preflightCount?:number;
  /** Non-identifying counters for fixed deductions, never inferred from display text.
   * missed excludes critical issues and the separately priced Bar reminder. */
  units?:{missed:number;critical?:number;normal?:number;reminder?:number;due?:number};
  /** Capture-only fallback for deployments predating normal repair deductions. */
  legacyMaintenance?:HouseScoreInput;
  credit:number|'PENDING'|'UNCONFIRMED'|'NA';
};
export type HouseScoreItem=HouseScoreInput & {
  canViewRepairs?:true;
  state:'MET'|'MISSED'|'PARTIAL'|'PENDING'|'UNCONFIRMED'|'NA';
  lost:number;
};
export type HouseDayScore={
  formula?:3|4;assessed?:number;checksAssessed?:number;
  date:string;asOf:string;status:'LIVE'|'CLOSED';percent:number|null;partial:boolean;items:HouseScoreItem[];
};

// These are shares of the 100-point weekly scorecard. Report-only measures
// are never redistributed to the few checks due early in a shift.
const limits:Record<string,number>={
  occupancy:HOUSE_SCORE_WEIGHTS.Rooms/7,
  sales:HOUSE_SCORE_WEIGHTS.Bar/3,opening:HOUSE_SCORE_WEIGHTS.Bar/6,closing:HOUSE_SCORE_WEIGHTS.Bar/6,
  dob:3.75,followUp:3.75,birthday:3.75,preflight:2.5,execution:2.5,
  walkthrough:1,morningHuddle:0.7,afternoonHuddle:1,housekeeping:1.5,handover:0.8,
  inspections:10,maintenance:2.5,exceptions:2.5
};
export function houseScoreLimit(key:string){
  if(!Object.hasOwn(limits,key))throw Error('Unknown score measure');
  return limits[key];
}

function fixedLoss(item:HouseScoreItem,credit:number,live:boolean){
  const {key,units:u,preflightCount}=item;
  let available=houseScoreLimit(key);
  let cost=available*(1-credit);
  if(u){
    const count=(v:number)=>Number.isSafeInteger(v)&&v>=0;
    if(!count(u.missed)||u.critical!==undefined&&(!count(u.critical)||!['maintenance','exceptions'].includes(key))||
       u.normal!==undefined&&(key!=='maintenance'||!count(u.normal))||
       u.reminder!==undefined&&(key!=='opening'||![0,0.5,1].includes(u.reminder))||
       u.due!==undefined&&(key!=='preflight'||!count(u.due)||!u.due||u.due>(preflightCount??0)))
      throw Error('Invalid deduction counts');
  }
  const missed=u?.missed??0;
  switch(key){
    case 'opening':
      if(live){available=1;cost=1-credit;}
      else {
        if(!u||u.reminder===undefined||missed>14||Math.abs(15*(1-credit)-missed-u.reminder)>1e-8)
          throw Error('Invalid opening counts');
        cost=missed*(available-1)/14+u.reminder;
      }
      break;
    case 'preflight':
      if(!preflightCount||!u?.due||Math.abs((1-credit)*u.due-missed)>1e-8)
        throw Error('Invalid program counts');
      // Reserve later programs' shares until their own start times.
      cost=available*missed/preflightCount;
      available=available*u.due/preflightCount;
      break;
    case 'followUp':cost=1.25*missed;break;
    case 'birthday':cost=2.5*missed;break;
    case 'execution':cost=0.25*missed;break;
    case 'inspections':cost=0.5*missed;break;
    case 'maintenance':
    case 'exceptions':cost=1.25*missed+2.5*(u?.critical??0)+0.5*(u?.normal??0);break;
    // The other checklists have equal-cost boxes. Apply their actual missing
    // fraction to the fixed list limit (including the eleven closing checks).
  }
  if((credit===1)!==(cost===0))throw Error('Missing or contradictory deduction evidence');
  return {available,lost:Math.min(available,cost)};
}

// Earlier rules remain available to verify saved results without regrading them.
export function houseDayScore(date:string,asOf:string,status:HouseDayScore['status'],inputs:HouseScoreInput[],version:1|2|3|4=2):HouseDayScore{
  const counts=new Map<HouseScoreInput['area'],number>();
  const seen=new Set<string>();
  const items=inputs.map((item):HouseScoreItem=>{
    const id=item.area+'|'+item.key;
    if(seen.has(id))throw Error('Duplicate House score check');
    seen.add(id);
    const credit=status==='CLOSED'&&item.credit==='PENDING'?'UNCONFIRMED':item.credit;
    if(typeof credit==='number'){
      if(!Number.isFinite(credit)||credit<0||credit>1)throw Error('Invalid House score credit');
      counts.set(item.area,(counts.get(item.area)??0)+1);
    }
    return {...item,credit,state:typeof credit!=='number'?credit:credit===1?'MET':credit===0?'MISSED':'PARTIAL',lost:0};
  });
  const partial=!counts.size||items.some(item=>item.state==='UNCONFIRMED');
  const weight=[...counts.keys()].reduce((sum,area)=>sum+HOUSE_SCORE_WEIGHTS[area],0);
  let deducted=0,assessed=0;
  for(const item of items){
    if(typeof item.credit!=='number')continue;
    if(version===4&&item.key==='occupancy'){
      // Credit is the fraction of the target attained. Recover percentage
      // points at source precision, independently of the Rooms weight.
      if(item.area!=='Rooms'||item.units)throw Error('Invalid occupancy evidence');
      item.lost=Math.round(HOUSE_OCCUPANCY_TARGET*(1-item.credit)*100)/100;
      deducted+=item.lost;
      continue;
    }
    if(version===3||version===4){
      const result=fixedLoss(item,item.credit,status==='LIVE');
      item.lost=result.lost;
      assessed+=result.available;
      deducted+=item.lost;
      continue;
    }
    // Live opening measures only the 17:30 reminder. Reserve one point for it
    // without redistributing the rest. At close the full checklist replaces it.
    const reminder=version===2&&status==='LIVE'&&item.area==='Bar'&&item.key==='opening';
    item.lost=reminder?1-item.credit:100*HOUSE_SCORE_WEIGHTS[item.area]*(1-item.credit)/(weight*counts.get(item.area)!);
    deducted+=item.lost;
  }
  // An incomplete day can show a provisional deduction, never an all-clear.
  const percent=!weight||(partial&&!deducted)?null:deducted?Math.max(0,Math.min(99,Math.round(100-deducted))):100;
  // An uncapped occupancy loss is not a fixed slice of the weekly budget.
  const coverage=version===4?{formula:4 as const,checksAssessed:items.filter(i=>typeof i.credit==='number').length}
    :version===3?{formula:3 as const,assessed}:{};
  return {date,asOf,status,percent,partial,items,...coverage};
}
