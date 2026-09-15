export type ManagementAlertRuleId=
  |"OCCUPANCY_BELOW_THRESHOLD"
  |"BAR_DISCOUNT_RATE"
  |"INVENTORY_VARIANCE"
  |"MONEY_DISCREPANCY"
  |"GUEST_RECOVERY_OVERDUE"
  |"PAYMENT_DEADLINE"
  |"PERMIT_DEADLINE";

export type ManagementAlertSeverity="WATCH"|"HIGH"|"CRITICAL";

export type ManagementAlertCandidate={
  ruleId:ManagementAlertRuleId;
  severity:ManagementAlertSeverity;
  title:string;
  fact:string;
  impact:string;
  owner:string;
  action:string;
  deadline:string;
  sourceObservedAt:string;
  fingerprint:string;
};

export type ManagementAlertFacts={
  occupancy?:{status:"LIVE"|"UNAVAILABLE";pct:number|null;asOf:string};
  bar?:{status:"LIVE"|"UNAVAILABLE";discounts:number|null;grossSales:number|null;unexplainedDiscounts:number|null;asOf:string};
  inventory?:{status:"LIVE"|"UNAVAILABLE";unexplainedUnits:number|null;varianceValue:number|null;asOf:string};
  money?:{status:"LIVE"|"UNAVAILABLE";currency:string;absoluteVariance:number|null;detail:string;asOf:string};
  guestRecovery?:{status:"LIVE"|"UNAVAILABLE";openCount:number;overdueCount:number;oldestDue:string|null;asOf:string};
  paymentDeadlines?:{status:"LIVE"|"UNAVAILABLE";overdueCount:number;dueSoonCount:number;nearestDue:string|null;asOf:string};
  permitDeadlines?:{status:"LIVE"|"UNAVAILABLE";overdueCount:number;dueSoonCount:number;nearestDue:string|null;asOf:string};
};

export type ManagementAlertThresholds={
  occupancyPct:number;
  barDiscountRatePct:number;
  inventoryVarianceUnits:number;
  moneyVarianceMxn:number;
  guestRecoveryOverdueCount:number;
  deadlineWarningDays:number;
};

const money=(value:number)=>`MX$${new Intl.NumberFormat("en-US",{minimumFractionDigits:0,maximumFractionDigits:2}).format(value)}`;
const pct=(value:number)=>`${Math.round((value+Number.EPSILON)*10)/10}%`;
const dateOnly=(value:string|null)=>value?.slice(0,10)||"Unavailable";

export function formatManagementAlert(alert:Pick<ManagementAlertCandidate,"title"|"fact"|"impact"|"owner"|"action"|"deadline">){
  return `HOUSE OS — ${alert.title}\n${alert.fact}\n\nImpact: ${alert.impact}\nOwner: ${alert.owner}\nAction: ${alert.action}\nDeadline: ${alert.deadline}`;
}

export function evaluateManagementAlerts(facts:ManagementAlertFacts,thresholds:ManagementAlertThresholds):ManagementAlertCandidate[]{
  const alerts:ManagementAlertCandidate[]=[];
  const occupancy=facts.occupancy;
  if(occupancy?.status==="LIVE"&&occupancy.pct!==null&&occupancy.pct<thresholds.occupancyPct){
    alerts.push({ruleId:"OCCUPANCY_BELOW_THRESHOLD",severity:occupancy.pct<thresholds.occupancyPct-15?"CRITICAL":"HIGH",title:"OCCUPANCY ALERT",fact:`Occupancy today: ${pct(occupancy.pct)}\nThreshold: ${pct(thresholds.occupancyPct)}`,impact:"Occupied capacity is below the management target and revenue is at risk.",owner:"Revenue / Operations",action:"Review pickup, inventory, rate and same-day sales actions.",deadline:"Before today’s next revenue review",sourceObservedAt:occupancy.asOf,fingerprint:`occupancy:${Math.floor(occupancy.pct)}:${thresholds.occupancyPct}`});
  }
  const bar=facts.bar;
  if(bar?.status==="LIVE"&&bar.discounts!==null&&bar.grossSales!==null&&bar.grossSales>0){
    const rate=bar.discounts/bar.grossSales*100;
    if(rate>thresholds.barDiscountRatePct)alerts.push({ruleId:"BAR_DISCOUNT_RATE",severity:rate>thresholds.barDiscountRatePct+10?"CRITICAL":"HIGH",title:"BAR ALERT",fact:`Discounts today: ${money(bar.discounts)}\nDiscount rate: ${pct(rate)}\nThreshold: ${pct(thresholds.barDiscountRatePct)}${bar.unexplainedDiscounts===null?"":`\nUnexplained discounts: ${money(bar.unexplainedDiscounts)}`}`,impact:"Bar margin is materially below target.",owner:"Bar / Operations",action:"Review the discount report and document every exception.",deadline:"Before tomorrow’s Daily Brief",sourceObservedAt:bar.asOf,fingerprint:`bar-discount:${Math.floor(rate)}:${Math.round(bar.discounts)}`});
  }
  const inventory=facts.inventory;
  if(inventory?.status==="LIVE"&&inventory.unexplainedUnits!==null&&Math.abs(inventory.unexplainedUnits)>thresholds.inventoryVarianceUnits){
    alerts.push({ruleId:"INVENTORY_VARIANCE",severity:"CRITICAL",title:"INVENTORY ALERT",fact:`Unexplained quantity variance: ${inventory.unexplainedUnits} units${inventory.varianceValue===null?"":`\nEstimated value: ${money(Math.abs(inventory.varianceValue))}`}`,impact:"Physical inventory no longer reconciles to recorded sales and governed adjustments.",owner:"Bar / Operations",action:"Freeze unsupported adjustments and reconcile movements against the last verified count.",deadline:"Before the next stock movement",sourceObservedAt:inventory.asOf,fingerprint:`inventory:${inventory.unexplainedUnits}:${inventory.varianceValue??"na"}`});
  }
  const moneyFact=facts.money;
  if(moneyFact?.status==="LIVE"&&moneyFact.absoluteVariance!==null&&moneyFact.absoluteVariance>thresholds.moneyVarianceMxn){
    alerts.push({ruleId:"MONEY_DISCREPANCY",severity:"CRITICAL",title:"MONEY ALERT",fact:`Unreconciled variance: ${money(moneyFact.absoluteVariance)}\n${moneyFact.detail}`,impact:"Recorded money and independently observed money do not reconcile.",owner:"Finance / Operations",action:"Preserve evidence and resolve or formally escalate the variance.",deadline:"Before the closing is accepted",sourceObservedAt:moneyFact.asOf,fingerprint:`money:${Math.round(moneyFact.absoluteVariance)}:${moneyFact.detail}`});
  }
  const guest=facts.guestRecovery;
  if(guest?.status==="LIVE"&&guest.overdueCount>=thresholds.guestRecoveryOverdueCount){
    alerts.push({ruleId:"GUEST_RECOVERY_OVERDUE",severity:guest.overdueCount>=3?"CRITICAL":"HIGH",title:"GUEST RECOVERY ALERT",fact:`Open recovery cases: ${guest.openCount}\nOverdue follow-ups: ${guest.overdueCount}\nOldest deadline: ${dateOnly(guest.oldestDue)}`,impact:"A promised guest recovery action is unresolved past its deadline.",owner:"Guest Care / Operations",action:"Contact the guest, complete the recovery loop, or escalate with a named next action.",deadline:"Now",sourceObservedAt:guest.asOf,fingerprint:`guest-recovery:${guest.overdueCount}:${dateOnly(guest.oldestDue)}`});
  }
  const payments=facts.paymentDeadlines;
  if(payments?.status==="LIVE"&&(payments.overdueCount>0||payments.dueSoonCount>0)){
    alerts.push({ruleId:"PAYMENT_DEADLINE",severity:payments.overdueCount>0?"CRITICAL":"WATCH",title:"PAYMENT DEADLINE ALERT",fact:`Overdue payments: ${payments.overdueCount}\nDue within warning window: ${payments.dueSoonCount}\nNearest deadline: ${dateOnly(payments.nearestDue)}`,impact:"A required operating payment may be missed or paid late.",owner:"Finance",action:"Confirm the payment owner, evidence and scheduled payment state.",deadline:payments.overdueCount>0?"Now":"Before the nearest due date",sourceObservedAt:payments.asOf,fingerprint:`payments:${payments.overdueCount}:${payments.dueSoonCount}:${dateOnly(payments.nearestDue)}`});
  }
  const permits=facts.permitDeadlines;
  if(permits?.status==="LIVE"&&(permits.overdueCount>0||permits.dueSoonCount>0)){
    alerts.push({ruleId:"PERMIT_DEADLINE",severity:permits.overdueCount>0?"CRITICAL":"HIGH",title:"PERMIT DEADLINE ALERT",fact:`Expired permits: ${permits.overdueCount}\nExpiring within warning window: ${permits.dueSoonCount}\nNearest deadline: ${dateOnly(permits.nearestDue)}`,impact:"The property may lose permission to operate or incur a compliance penalty.",owner:"Administration / Legal",action:"Confirm renewal submission, payment and acceptance evidence.",deadline:permits.overdueCount>0?"Now":"Before the nearest expiry date",sourceObservedAt:permits.asOf,fingerprint:`permits:${permits.overdueCount}:${permits.dueSoonCount}:${dateOnly(permits.nearestDue)}`});
  }
  return alerts;
}
