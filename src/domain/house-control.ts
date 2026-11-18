export type HouseControlLevel="CLEAR"|"WATCH"|"FAILED";

export type HouseControlCheck={
  id:string;
  label:string;
  level:HouseControlLevel;
  detail:string;
};

export type HouseControlInput={
  pmsStatus:"LIVE"|"LOADING"|"FAILED";
  exceptions:{active:number;critical:number};
  maintenance:{active:number;critical:number};
  event:{recorded:number;required:number;atRisk:number;blockers:number};
  turnover:{total:number;atRisk:number;inspectionDue:number};
  blockedBeds:number;
  unconfirmedBeds?:number;
  /** Retired commissioning context only; never a current alert or physical acceptance. */
  commissioningHistoryBeds?:number;
};

export type HouseControlMeasurement={
  score:number|null;
  satisfied:number;
  total:number;
  checks:HouseControlCheck[];
};

const points:Record<HouseControlLevel,number>={CLEAR:1,WATCH:.5,FAILED:0};

export function measureHouseControl(input:HouseControlInput):HouseControlMeasurement{
  const checks:HouseControlCheck[]=[];

  if(input.pmsStatus!=="LOADING"){
    checks.push({
      id:"pms",
      label:"Live PMS",
      level:input.pmsStatus==="LIVE"?"CLEAR":"FAILED",
      detail:input.pmsStatus==="LIVE"?"Cloudbeds live state available":"Cloudbeds live state unavailable",
    });
  }

  checks.push({
    id:"exceptions",
    label:"Operating exceptions",
    level:input.exceptions.critical>0?"FAILED":input.exceptions.active>0?"WATCH":"CLEAR",
    detail:input.exceptions.critical>0?`${input.exceptions.critical} critical`:input.exceptions.active>0?`${input.exceptions.active} high-priority open`:"No high-priority exception",
  });

  checks.push({
    id:"maintenance",
    label:"Maintenance",
    level:input.maintenance.critical>0?"FAILED":input.maintenance.active>0?"WATCH":"CLEAR",
    detail:input.maintenance.critical>0?`${input.maintenance.critical} critical`:input.maintenance.active>0?`${input.maintenance.active} urgent / critical open`:"No urgent or critical maintenance",
  });

  checks.push({
    id:"bed-truth",
    label:"Physical bed truth",
    level:input.blockedBeds>0?"FAILED":(input.unconfirmedBeds??0)>0?"WATCH":"CLEAR",
    detail:input.blockedBeds>0?`${input.blockedBeds} blocked by assignment discrepancy`:(input.unconfirmedBeds??0)>0?`${input.unconfirmedBeds} units have unconfirmed current readiness · independent verification still required`:"No physical assignment block",
  });

  if(input.event.recorded>0){
    checks.push({
      id:"event-readiness",
      label:"Event readiness",
      level:input.event.blockers>0?"FAILED":input.event.atRisk>0||input.event.recorded<input.event.required?"WATCH":"CLEAR",
      detail:input.event.blockers>0?`${input.event.blockers} blocker`:input.event.atRisk>0?`${input.event.atRisk} item at risk`:input.event.recorded<input.event.required?`${input.event.recorded}/${input.event.required} checks recorded`:"Preflight ready",
    });
  }

  if(input.turnover.total>0){
    checks.push({
      id:"turnover-readiness",
      label:"Turnover readiness",
      level:input.turnover.atRisk>0?"FAILED":input.turnover.inspectionDue>0?"WATCH":"CLEAR",
      detail:input.turnover.atRisk>0?`${input.turnover.atRisk} turnover at risk / blocked`:input.turnover.inspectionDue>0?`${input.turnover.inspectionDue} awaiting verification`:"No turnover risk recorded",
    });
  }

  const satisfied=checks.filter(check=>check.level==="CLEAR").length;
  const total=checks.length;
  const score=input.pmsStatus==="LOADING"?null:total?Math.round(checks.reduce((sum,check)=>sum+points[check.level],0)/total*100):null;
  return{score,satisfied,total,checks};
}
