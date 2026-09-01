export type RevenueDormTier=12|8|6;
export type RevenueSeason="LOW"|"MID"|"HIGH"|"SPECIAL"|"SUPER_SPECIAL";

export type RevenueUpgradeStrategy={
  enabled:boolean;
  lookaheadDays:number;
  maxOccupancyPct:number;
  hierarchy:RevenueDormTier[];
  executionMode:"RECOMMEND";
  requireWholeStayAvailability:boolean;
  upgradesOnly:boolean;
  avoidSplitStay:boolean;
};

export type RevenueEventReleaseStep={
  daysBefore:number;
  releasePct:number;
  priceIncreasePct:number;
  pricingNote:string;
};

export type RevenueEventReleaseStrategy={
  enabled:boolean;
  releaseBasis:"TOTAL_INVENTORY";
  pricingMode:"RECOMMEND_PERCENT_CHANGE";
  steps:RevenueEventReleaseStep[];
};

export type RevenueStrategyConfig={
  kind:"REVENUE_INVENTORY";
  enabled:boolean;
  executionMode:"RECOMMEND";
  upgrade:RevenueUpgradeStrategy;
  eventRelease:RevenueEventReleaseStrategy;
};

export type RevenueTierState={capacity:number;booked:number;available:number};
export type RevenueInventoryDay={
  date:string;
  occupancyPct:number;
  bookedUnits:number;
  totalCapacity:number;
  exactAssignment:boolean;
  tiers:Record<RevenueDormTier,RevenueTierState>;
};
export type RevenueReservation={
  reservationID:string;
  guestName:string;
  checkIn:string;
  checkOut:string;
  units:number;
  tier:RevenueDormTier|null;
  exactAssignment:boolean;
};
export type RevenueManagedEvent={
  id:string;
  title:string;
  date:string;
  endDate?:string;
  season?:RevenueSeason;
};

export type RevenueUpgradeOpportunity={
  kind:"UPGRADE";
  date:string;
  occupancyPct:number;
  fromTier:RevenueDormTier;
  toTier:RevenueDormTier;
  eligibleReservations:Array<Pick<RevenueReservation,"reservationID"|"guestName"|"checkIn"|"checkOut"|"units">>;
  reopenBeds:number;
  sourceAvailable:number;
  destinationAvailable:number;
  rationale:string;
};

export type RevenueEventCheckpoint={
  kind:"EVENT_CHECKPOINT";
  eventId:string;
  title:string;
  date:string;
  endDate?:string;
  season?:RevenueSeason;
  daysUntil:number;
  activeCheckpointDaysBefore:number;
  cumulativeReleaseTargetPct:number;
  checkpointReleasePct:number;
  priceIncreasePct:number;
  pricingNote:string;
  nextCheckpointDaysBefore:number|null;
  actualReleasePct:null;
  actualRate:null;
  rationale:string;
};

export type RevenueStrategyEvaluation={
  upgradeOpportunities:RevenueUpgradeOpportunity[];
  eventCheckpoints:RevenueEventCheckpoint[];
};

const DAY_MS=86_400_000;
const parseDate=(value:string)=>Date.parse(`${value}T00:00:00Z`);
const dayDistance=(from:string,to:string)=>Math.round((parseDate(to)-parseDate(from))/DAY_MS);
const activeOn=(reservation:RevenueReservation,date:string)=>reservation.checkIn<=date&&date<reservation.checkOut;

function wholeStayFits(reservation:RevenueReservation,toTier:RevenueDormTier,inventory:Map<string,RevenueInventoryDay>){
  let cursor=parseDate(reservation.checkIn),end=parseDate(reservation.checkOut);
  if(!Number.isFinite(cursor)||!Number.isFinite(end)||end<=cursor)return false;
  while(cursor<end){const date=new Date(cursor).toISOString().slice(0,10),day=inventory.get(date);if(!day||!day.exactAssignment||day.tiers[toTier].available<reservation.units)return false;cursor+=DAY_MS;}
  return true;
}

/**
 * Pure recommendation engine. It never mutates Cloudbeds or House OS.
 * Thresholds/hierarchy come only from the published Revenue Standard passed in.
 */
export function evaluateRevenueStrategy(input:{
  asOfDate:string;
  policy:RevenueStrategyConfig;
  inventory:RevenueInventoryDay[];
  reservations:RevenueReservation[];
  events?:RevenueManagedEvent[];
}):RevenueStrategyEvaluation{
  const {asOfDate,policy}=input,inventoryMap=new Map(input.inventory.map(day=>[day.date,day]));
  const upgradeOpportunities:RevenueUpgradeOpportunity[]=[];
  if(policy.enabled&&policy.upgrade.enabled){
    const hierarchy=policy.upgrade.hierarchy;
    for(const day of input.inventory){
      const horizonDay=dayDistance(asOfDate,day.date);
      if(horizonDay<0||horizonDay>policy.upgrade.lookaheadDays||!day.exactAssignment||day.occupancyPct>=policy.upgrade.maxOccupancyPct)continue;
      for(let i=0;i<hierarchy.length-1;i++){
        const fromTier=hierarchy[i],toTier=hierarchy[i+1],source=day.tiers[fromTier],destination=day.tiers[toTier];
        if(source.capacity<=0||source.available>0||destination.available<=0)continue;
        const candidates=input.reservations.filter(reservation=>reservation.exactAssignment&&reservation.tier===fromTier&&activeOn(reservation,day.date)&&(!policy.upgrade.requireWholeStayAvailability||wholeStayFits(reservation,toTier,inventoryMap)));
        let remaining=destination.available,reopenBeds=0;const eligible:RevenueUpgradeOpportunity["eligibleReservations"]=[];
        for(const reservation of candidates.sort((a,b)=>a.checkOut.localeCompare(b.checkOut)||a.checkIn.localeCompare(b.checkIn))){if(reservation.units>remaining)continue;remaining-=reservation.units;reopenBeds+=reservation.units;eligible.push({reservationID:reservation.reservationID,guestName:reservation.guestName,checkIn:reservation.checkIn,checkOut:reservation.checkOut,units:reservation.units});}
        if(!eligible.length)continue;
        upgradeOpportunities.push({kind:"UPGRADE",date:day.date,occupancyPct:day.occupancyPct,fromTier,toTier,eligibleReservations:eligible,reopenBeds,sourceAvailable:source.available,destinationAvailable:destination.available,rationale:`${fromTier}-bed inventory is sold out while property occupancy is ${day.occupancyPct}% (< ${policy.upgrade.maxOccupancyPct}%). ${reopenBeds} bed${reopenBeds===1?"":"s"} can be reopened by moving eligible bookings ${fromTier}→${toTier} without splitting a stay.`});
      }
    }
  }

  const eventCheckpoints:RevenueEventCheckpoint[]=[];
  if(policy.enabled&&policy.eventRelease.enabled){
    const steps=[...policy.eventRelease.steps].sort((a,b)=>b.daysBefore-a.daysBefore);
    for(const event of input.events||[]){
      const daysUntil=dayDistance(asOfDate,event.date);if(daysUntil<0||!steps.length||daysUntil>steps[0].daysBefore)continue;
      const reached=steps.filter(step=>step.daysBefore>=daysUntil);if(!reached.length)continue;
      const active=[...reached].sort((a,b)=>a.daysBefore-b.daysBefore)[0];
      const cumulative=Math.round(reached.reduce((sum,step)=>sum+step.releasePct,0)*10000)/100;
      const future=steps.filter(step=>step.daysBefore<daysUntil).sort((a,b)=>b.daysBefore-a.daysBefore)[0]||null;
      eventCheckpoints.push({kind:"EVENT_CHECKPOINT",eventId:event.id,title:event.title,date:event.date,endDate:event.endDate,season:event.season,daysUntil,activeCheckpointDaysBefore:active.daysBefore,cumulativeReleaseTargetPct:cumulative,checkpointReleasePct:Math.round(active.releasePct*10000)/100,priceIncreasePct:Math.round(active.priceIncreasePct*10000)/100,pricingNote:active.pricingNote,nextCheckpointDaysBefore:future?.daysBefore??null,actualReleasePct:null,actualRate:null,rationale:`${event.title} is T-${daysUntil}. Published strategy target is ${cumulative}% cumulative inventory released at this checkpoint. House OS has not yet connected a verified released-allotment feed, so actual release is not asserted. Pricing action remains a recommendation (${active.priceIncreasePct?`+${Math.round(active.priceIncreasePct*100)}%`:`base seasonal rate`}).`});
    }
  }
  return{upgradeOpportunities,eventCheckpoints};
}

export function revenueStrategyErrors(policy:RevenueStrategyConfig|undefined){
  if(!policy)return[];
  const errors:string[]=[];
  if(policy.kind!=="REVENUE_INVENTORY")errors.push("Revenue strategy kind is invalid.");
  if(policy.executionMode!=="RECOMMEND")errors.push("Revenue strategy v1 must remain RECOMMEND-only.");
  if(policy.upgrade.enabled){
    if(!Number.isFinite(policy.upgrade.lookaheadDays)||policy.upgrade.lookaheadDays<1||policy.upgrade.lookaheadDays>365)errors.push("Upgrade look-ahead must be 1–365 days.");
    if(!Number.isFinite(policy.upgrade.maxOccupancyPct)||policy.upgrade.maxOccupancyPct<=0||policy.upgrade.maxOccupancyPct>100)errors.push("Upgrade occupancy threshold must be >0 and <=100%.");
    if(policy.upgrade.hierarchy.length<2||new Set(policy.upgrade.hierarchy).size!==policy.upgrade.hierarchy.length)errors.push("Upgrade hierarchy must contain at least two unique dorm tiers.");
  }
  if(policy.eventRelease.enabled){
    if(!policy.eventRelease.steps.length)errors.push("Event release strategy requires at least one checkpoint.");
    const total=policy.eventRelease.steps.reduce((sum,step)=>sum+step.releasePct,0);
    if(Math.abs(total-1)>0.0001)errors.push("Event release percentages must total 100% of inventory.");
    for(const step of policy.eventRelease.steps){if(step.daysBefore<0||step.releasePct<=0||step.releasePct>1||step.priceIncreasePct<0)errors.push("Event checkpoint values are invalid.");}
  }
  return errors;
}
