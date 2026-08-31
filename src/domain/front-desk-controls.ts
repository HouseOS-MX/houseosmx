import type {GuestCase,UiRole} from "@/domain/types";

export type LateCheckoutStage="BEFORE_CHECKOUT"|"OVERDUE"|"BELONGINGS_DUE"|"EXTRA_NIGHT_DUE";
export type LateCheckoutSchedule={checkoutMinute:number;belongingsMinute:number;extraNightMinute:number};

export function lateCheckoutSchedule(checkoutMinute=11*60):LateCheckoutSchedule{
  return{checkoutMinute,belongingsMinute:checkoutMinute+60,extraNightMinute:checkoutMinute+150};
}

export function lateCheckoutStage(nowMinute:number,checkoutMinute=11*60):LateCheckoutStage{
  const schedule=lateCheckoutSchedule(checkoutMinute);
  if(nowMinute<schedule.checkoutMinute)return "BEFORE_CHECKOUT";
  if(nowMinute<schedule.belongingsMinute)return "OVERDUE";
  if(nowMinute<schedule.extraNightMinute)return "BELONGINGS_DUE";
  return "EXTRA_NIGHT_DUE";
}

export function lateCheckoutStageLabel(stage:LateCheckoutStage){
  return stage==="BEFORE_CHECKOUT"?"Checkout not due":stage==="OVERDUE"?"Checkout overdue":stage==="BELONGINGS_DUE"?"Belongings action due":"Extra-night action due";
}

export function canVerifyTurnoverBed(role:UiRole){
  // Current policy: every Front Desk user may verify. Lead/manager restriction is intentionally open for later refinement.
  return role==="Reception"||role==="General Manager"||role==="Owner";
}

export function openBedBlockUnitIds(cases:GuestCase[]){
  const ids=new Set<string>();
  for(const item of cases){
    if(item.status==="RESOLVED")continue;
    for(const id of item.blockedUnitIds??[])if(id)ids.add(id);
  }
  return ids;
}

export function activeBedDiscrepancies(cases:GuestCase[]){
  return cases.filter(item=>item.status!=="RESOLVED"&&(item.blockedUnitIds?.length??0)>0);
}
