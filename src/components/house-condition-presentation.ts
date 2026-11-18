import {measureHouseControl,type HouseControlInput} from '@/domain/house-control';

export type ConditionMeaning='CLEAR'|'BLOCKED'|'NEEDS ATTENTION'|'UNCONFIRMED';
/** Presentation only: these meanings never change the existing points or critical tone. */
export function presentHouseControls(input:HouseControlInput){
 const measurement=measureHouseControl(input);
 const checks=measurement.checks.map(check=>{
  let meaning:ConditionMeaning=check.level==='CLEAR'?'CLEAR':'NEEDS ATTENTION';
  let label=check.label,detail=check.detail;
  if(check.id==='pms'){
   label='PMS data availability';meaning=input.pmsStatus==='LIVE'?'CLEAR':'UNCONFIRMED';
   detail=input.pmsStatus==='LIVE'?'Confirmed PMS data available within its source validity window.':'PMS data unavailable; the current state cannot be confirmed.';
  }else if(check.id==='bed-truth'){
   meaning=input.blockedBeds>0?'BLOCKED':(input.unconfirmedBeds??0)>0?'UNCONFIRMED':'CLEAR';
   detail=input.blockedBeds>0?`${input.blockedBeds} recorded physical assignment block${input.blockedBeds===1?'':'s'}.`:check.detail;
   if(input.blockedBeds>0&&(input.unconfirmedBeds??0)>0)detail+=` Separately, ${input.unconfirmedBeds} units have unconfirmed readiness.`;
  }else if(check.id==='turnover-readiness'&&input.turnover.atRisk>0){
   meaning='UNCONFIRMED';
   detail=`${input.turnover.atRisk} of ${input.turnover.total} turnover items at risk / blocked; readiness requires confirmation. This aggregate does not distinguish a recorded block from missing completion evidence, and does not prove work was not done.`;
  }else if(check.id==='event-readiness'){
   meaning=input.event.blockers>0?'BLOCKED':input.event.atRisk>0?'NEEDS ATTENTION':input.event.recorded<input.event.required?'UNCONFIRMED':'CLEAR';
  }
  return {...check,label,detail,meaning,points:check.level==='CLEAR'?1:check.level==='WATCH'?.5:0};
 });
 const reasons:{meaning:ConditionMeaning;detail:string;summary:string;control?:'bed-truth'}[]=[];
 if(input.blockedBeds>0)reasons.push({control:'bed-truth',meaning:'BLOCKED',summary:`${input.blockedBeds} bed block${input.blockedBeds===1?'':'s'}`,detail:`${input.blockedBeds} recorded bed assignment block${input.blockedBeds===1?'':'s'}`});
 if(input.exceptions.critical>0)reasons.push({meaning:'NEEDS ATTENTION',summary:`${input.exceptions.critical} critical exception${input.exceptions.critical===1?'':'s'}`,detail:`${input.exceptions.critical} critical operating exception${input.exceptions.critical===1?'':'s'}`});
 else if(input.exceptions.active>0)reasons.push({meaning:'NEEDS ATTENTION',summary:`${input.exceptions.active} exception${input.exceptions.active===1?'':'s'}`,detail:`${input.exceptions.active} high-priority operating exception${input.exceptions.active===1?'':'s'}`});
 if(input.maintenance.critical>0)reasons.push({meaning:'NEEDS ATTENTION',summary:`${input.maintenance.critical} critical repair${input.maintenance.critical===1?'':'s'}`,detail:`${input.maintenance.critical} critical maintenance issue${input.maintenance.critical===1?'':'s'}`});
 else if(input.maintenance.active>0)reasons.push({meaning:'NEEDS ATTENTION',summary:`${input.maintenance.active} urgent repair${input.maintenance.active===1?'':'s'}`,detail:`${input.maintenance.active} urgent maintenance issue${input.maintenance.active===1?'':'s'} open`});
 if(input.event.recorded>0){
  if(input.event.blockers>0)reasons.push({meaning:'BLOCKED',summary:`${input.event.blockers} event block${input.event.blockers===1?'':'s'}`,detail:`${input.event.blockers} event blocker${input.event.blockers===1?'':'s'}`});
  if(input.event.atRisk>0)reasons.push({meaning:'NEEDS ATTENTION',summary:`${input.event.atRisk} event risk${input.event.atRisk===1?'':'s'}`,detail:`${input.event.atRisk} event check${input.event.atRisk===1?'':'s'} at risk`});
  if(input.event.recorded<input.event.required)reasons.push({meaning:'UNCONFIRMED',summary:`${input.event.recorded}/${input.event.required} event checks`,detail:`${input.event.recorded}/${input.event.required} event checks recorded`});
 }
 if(input.turnover.total>0){
  if(input.turnover.atRisk>0)reasons.push({meaning:'UNCONFIRMED',summary:`${input.turnover.atRisk}/${input.turnover.total} turnovers`,detail:`${input.turnover.atRisk}/${input.turnover.total} turnover items at risk / blocked; readiness requires confirmation`});
  if(input.turnover.inspectionDue>0)reasons.push({meaning:'NEEDS ATTENTION',summary:`${input.turnover.inspectionDue} inspection${input.turnover.inspectionDue===1?'':'s'}`,detail:`${input.turnover.inspectionDue} turnover item${input.turnover.inspectionDue===1?'':'s'} awaiting verification`});
 }
 if((input.unconfirmedBeds??0)>0)reasons.push({meaning:'UNCONFIRMED',summary:`${input.unconfirmedBeds} beds`,detail:`${input.unconfirmedBeds} units with unconfirmed readiness`});
 if(input.pmsStatus!=='LIVE')reasons.push({meaning:'UNCONFIRMED',summary:input.pmsStatus==='LOADING'?'PMS loading':'PMS unavailable',detail:input.pmsStatus==='LOADING'?'PMS data loading':'PMS data unavailable'});
 return {...measurement,checks,reasons};
}
