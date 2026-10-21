import {evaluateManagementAlerts,type ManagementAlertFacts,type ManagementAlertThresholds} from "@/domain/management-alert";
import {closingVariance} from "@/domain/front-desk-live-controls";
import type {RuntimeState} from "@/domain/types";
import {getCloudbedsManagementView} from "@/server/cloudbeds-management";
import {getFrontDeskClosingState} from "@/server/front-desk-closing";
import {getSharedDocument} from "@/server/house-store";
import {queueManagementAlert,recordManagementAlertDispatch} from "@/server/management-alert-store";
import {getParrotTodaySnapshot} from "@/server/parrot";
import {managementRecipients,sendWhatsappAlert} from "@/server/whatsapp-cloud";

const numberEnv=(name:string,fallback:number)=>{const value=Number(process.env[name]);return Number.isFinite(value)?value:fallback};
const localDate=(at=new Date())=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(at);
const thresholds=():ManagementAlertThresholds=>({occupancyPct:numberEnv("HOUSEOS_ALERT_OCCUPANCY_PCT",75),barDiscountRatePct:numberEnv("HOUSEOS_ALERT_BAR_DISCOUNT_RATE_PCT",15),inventoryVarianceUnits:numberEnv("HOUSEOS_ALERT_INVENTORY_VARIANCE_UNITS",0),moneyVarianceMxn:numberEnv("HOUSEOS_ALERT_MONEY_VARIANCE_MXN",0),guestRecoveryOverdueCount:numberEnv("HOUSEOS_ALERT_GUEST_RECOVERY_OVERDUE_COUNT",1),deadlineWarningDays:numberEnv("HOUSEOS_ALERT_DEADLINE_WARNING_DAYS",7)});

export async function collectManagementAlertFacts(at=new Date()):Promise<{facts:ManagementAlertFacts;unavailableRules:string[]}>{
  const unavailableRules:string[]=[];const facts:ManagementAlertFacts={};const asOf=at.toISOString();
  const [cloudbeds,bar,closing,house]=await Promise.allSettled([getCloudbedsManagementView(),getParrotTodaySnapshot(),getFrontDeskClosingState(localDate(at)),getSharedDocument("house")]);
  if(cloudbeds.status==="fulfilled")facts.occupancy={status:cloudbeds.value.today.status==="LIVE"?"LIVE":"UNAVAILABLE",pct:cloudbeds.value.today.occupancyPct,asOf:cloudbeds.value.asOf};else{facts.occupancy={status:"UNAVAILABLE",pct:null,asOf};unavailableRules.push("OCCUPANCY_BELOW_THRESHOLD")}
  if(bar.status==="fulfilled")facts.bar={status:bar.value.freshness==="LIVE"?"LIVE":"UNAVAILABLE",discounts:bar.value.summary.discounts,grossSales:bar.value.summary.grossSales,unexplainedDiscounts:null,asOf:bar.value.asOf};else{facts.bar={status:"UNAVAILABLE",discounts:null,grossSales:null,unexplainedDiscounts:null,asOf};unavailableRules.push("BAR_DISCOUNT_RATE")}
  if(closing.status==="fulfilled"&&closing.value.record){const variance=closingVariance(closing.value.record);facts.money={status:"LIVE",currency:closing.value.record.currency||"MXN",absoluteVariance:Math.abs(variance.cardVariance)+Math.abs(variance.cashVariance),detail:`Card variance ${variance.cardVariance}; cash variance ${variance.cashVariance}`,asOf:closing.value.record.submittedAt}}else{facts.money={status:"UNAVAILABLE",currency:"MXN",absoluteVariance:null,detail:"Closing source unavailable",asOf};unavailableRules.push("MONEY_DISCREPANCY")}
  if(house.status==="fulfilled"&&house.value?.state&&typeof house.value.state==="object"&&!Array.isArray(house.value.state)){
    const state=house.value.state as RuntimeState,now=at.getTime(),warning=thresholds().deadlineWarningDays*86_400_000;
    const open=state.guestCases.filter(row=>row.status!=="RESOLVED"),overdue=open.filter(row=>row.followUpDue&&Date.parse(row.followUpDue)<now),oldest=overdue.map(row=>row.followUpDue!).sort()[0]||null;
    facts.guestRecovery={status:"LIVE",openCount:open.length,overdueCount:overdue.length,oldestDue:oldest,asOf:house.value.updatedAt};
    const pending=state.payments.filter(row=>row.status!=="PAID"&&row.status!=="VERIFIED"&&Number.isFinite(Date.parse(row.due))),overduePayments=pending.filter(row=>Date.parse(row.due)<now),dueSoon=pending.filter(row=>Date.parse(row.due)>=now&&Date.parse(row.due)<=now+warning),nearest=pending.map(row=>row.due).sort()[0]||null;
    facts.paymentDeadlines={status:"LIVE",overdueCount:overduePayments.length,dueSoonCount:dueSoon.length,nearestDue:nearest,asOf:house.value.updatedAt};
  }else{facts.guestRecovery={status:"UNAVAILABLE",openCount:0,overdueCount:0,oldestDue:null,asOf};facts.paymentDeadlines={status:"UNAVAILABLE",overdueCount:0,dueSoonCount:0,nearestDue:null,asOf};unavailableRules.push("GUEST_RECOVERY_OVERDUE","PAYMENT_DEADLINE")}
  facts.inventory={status:"UNAVAILABLE",unexplainedUnits:null,varianceValue:null,asOf};facts.permitDeadlines={status:"UNAVAILABLE",overdueCount:0,dueSoonCount:0,nearestDue:null,asOf};unavailableRules.push("INVENTORY_VARIANCE","PERMIT_DEADLINE");
  return{facts,unavailableRules};
}

export async function runManagementAlerts(){
  const recipients=managementRecipients(),collected=await collectManagementAlertFacts(),candidates=evaluateManagementAlerts(collected.facts,thresholds()),cooldown=numberEnv("HOUSEOS_ALERT_COOLDOWN_MINUTES",360);let queued=0,sent=0,failed=0,deduplicated=0;
  for(const candidate of candidates){const alert=await queueManagementAlert(candidate,recipients.map(row=>row.id),cooldown);if(!alert){deduplicated++;continue}const retryable=new Set(alert.deliveries.filter(row=>row.status==="FAILED"||row.status==="QUEUED").map(row=>row.recipientId));if(!retryable.size){deduplicated++;continue}queued++;for(const recipient of recipients.filter(row=>retryable.has(row.id))){try{const result=await sendWhatsappAlert(candidate,recipient);await recordManagementAlertDispatch(alert.id,recipient.id,{messageId:result.messageId});sent++;}catch(error){await recordManagementAlertDispatch(alert.id,recipient.id,{errorCode:error instanceof Error?error.message:"Unknown dispatch failure"});failed++;}}}
  return{ok:failed===0,mode:"INDIVIDUAL_FANOUT" as const,observedCandidates:candidates.length,queued,deduplicated,sent,failed,unavailableRules:collected.unavailableRules};
}
