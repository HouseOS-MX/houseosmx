/** The first full Apapacho operating day on the new scorecard. */
export const HOUSE_SCORE_START='2026-12-28';
export const HOUSE_SCORE_WEIGHTS={Rooms:25,Bar:20,'Front Desk':15,Activities:10,Social:10,Operations:20} as const;
export type HouseScoreInput={
  area:Exclude<keyof typeof HOUSE_SCORE_WEIGHTS,'Social'>;
  key:string;label:string;detail:string;
  /** Number of scheduled preflights, independent of how many are due. */
  preflightCount?:number;
  credit:number|'PENDING'|'UNCONFIRMED'|'NA';
};
export type HouseScoreItem=HouseScoreInput & {
  state:'MET'|'MISSED'|'PARTIAL'|'PENDING'|'UNCONFIRMED'|'NA';
  lost:number;
};
export type HouseDayScore={
  date:string;asOf:string;status:'LIVE'|'CLOSED';percent:number|null;partial:boolean;items:HouseScoreItem[];
};

// Only due checks contribute. Each eligible department keeps its relative
// weight, divided equally among its measured checks. Social is weekly only.
export function houseDayScore(date:string,asOf:string,status:HouseDayScore['status'],inputs:HouseScoreInput[],version:1|2=2):HouseDayScore{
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
  let deducted=0;
  for(const item of items){
    if(typeof item.credit!=='number')continue;
    // Live opening measures only the 17:30 reminder. Reserve one point for it
    // without redistributing the rest. At close the full checklist replaces it.
    const reminder=version===2&&status==='LIVE'&&item.area==='Bar'&&item.key==='opening';
    item.lost=reminder?1-item.credit:100*HOUSE_SCORE_WEIGHTS[item.area]*(1-item.credit)/(weight*counts.get(item.area)!);
    deducted+=item.lost;
  }
  // An incomplete day can show a provisional deduction, never an all-clear.
  const percent=!weight||(partial&&!deducted)?null:deducted?Math.min(99,Math.round(100-deducted)):100;
  return {date,asOf,status,percent,partial,items};
}
