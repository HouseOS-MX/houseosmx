import type {GuestCase,UiRole} from "@/domain/types";

export type LateCheckoutStage="BEFORE_CHECKOUT"|"OVERDUE"|"BELONGINGS_DUE"|"EXTRA_NIGHT_DUE";

export function lateCheckoutStage(nowMinute:number):LateCheckoutStage{
  if(nowMinute<11*60)return "BEFORE_CHECKOUT";
  if(nowMinute<12*60)return "OVERDUE";
  if(nowMinute<13*60+30)return "BELONGINGS_DUE";
  return "EXTRA_NIGHT_DUE";
}

export function lateCheckoutStageLabel(stage:LateCheckoutStage){
  return stage==="BEFORE_CHECKOUT"?"Checkout not due":stage==="OVERDUE"?"Checkout overdue":stage==="BELONGINGS_DUE"?"12:00 action due":"13:30 action due";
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
