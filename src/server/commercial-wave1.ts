import {cloudbedsFetch} from './cloudbeds-request';
import {apapacho} from "@/config/properties/apapacho";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {commercialPolicyErrors,defaultCommercialWave1Policy,evaluateGrowth,evaluatePickup,evaluateTarget,type CommercialWave1Policy,type DemandSnapshot,type PickupSignal} from "@/domain/commercial-wave1";
import {getCanonicalCloudbedsReporting} from "@/server/cloudbeds-sync";
import type {CloudbedsManagementView} from "@/server/cloudbeds-management";
import type {CanonicalResult} from "@/server/canonical-data";
import type {CloudbedsRevenueReporting} from "@/server/cloudbeds-reporting-revenue";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {getRevenueStrategyReadModel} from "@/server/revenue-strategy";
import {liveSourceRefreshAllowed} from './live-source-policy';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const POLICY_SCOPE=`commercial-wave1:${PROPERTY_ID}`;
const HISTORY_SCOPE=`commercial-demand-history:${PROPERTY_ID}`;
const API_BASE="https://api.cloudbeds.com/api/v1.3";
const DAY_MS=86_400_000;
type Row=Record<string,unknown>;

export type DemandHistory={schemaVersion:1;snapshots:DemandSnapshot[]};
export type PrivateRoomDay={date:string;daysOut:number;bookedRooms:number;capacity:number;bookedPct:number;unknownAssignments:number;recommendation:null|{checkpointDaysBefore:number;thresholdPct:number;priceChangePct:number;reason:string}};
export type PrivateRoomPerformance={houseRoomId:string;name:string;bookedNights:number;availableNights:number;occupancyPct:number};

export type CommercialWave1ReadModel={
  ok:true;
  asOf:string;
  date:string;
  policy:CommercialWave1Policy;
  policyRevision:number;
  policyActive:boolean;
  policyErrors:string[];
  source:{financial:string;demand:string;privateRooms:string;mutationBoundary:string};
  financial:{
    currency:string;
    targets:ReturnType<typeof evaluateTarget>[];
    growth:ReturnType<typeof evaluateGrowth>[];
    investment:{enabled:boolean;investmentAmount:number|null;repaidToDate:number|null;remaining:number|null;progressPct:number|null;targetDate:string|null;requiredPerDay:number|null};
    actuals:{todayRevenue:number|null;weekRevenue:number|null;monthRevenue:number|null;todayAdr:number|null;todayRevpar:number|null;monthAdr:number|null;monthRevpar:number|null};
  };
  demand:{
    forwardDays:number;
    averageOccupancyNext14:number|null;
    seasonSignal:"HIGH_SEASON_CANDIDATE"|"LOW_SEASON_CANDIDATE"|"NO_SWITCH"|"NOT_CONFIGURED";
    pickup:PickupSignal[];
    pickupAlerts:PickupSignal[];
    upgradeOpportunities:Awaited<ReturnType<typeof getRevenueStrategyReadModel>>["upgradeOpportunities"];
    eventCheckpoints:Awaited<ReturnType<typeof getRevenueStrategyReadModel>>["eventCheckpoints"];
    privateRoomDays:PrivateRoomDay[];
    privateRoomPerformance:PrivateRoomPerformance[];
    warnings:string[];
  };
  freshness?:{state:'CURRENT'|'LAST_CONFIRMED';confirmedAt:string;ageMs:number};
};

const rec=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const arr=(value:unknown)=>Array.isArray(value)?value:[];
const str=(row:Row|null,keys:string[])=>{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number"&&Number.isFinite(value))return String(value)}return null};
const localDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const shiftDate=(date:string,days:number)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*DAY_MS).toISOString().slice(0,10);
const daysBetween=(from:string,to:string)=>Math.round((Date.parse(`${to}T00:00:00Z`)-Date.parse(`${from}T00:00:00Z`))/DAY_MS);
const priorYear=(date:string)=>{const [y,m,d]=date.split("-").map(Number);const next=new Date(Date.UTC(y-1,m-1,d));return next.toISOString().slice(0,10)};
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const statusActive=(status:string)=>!["canceled","cancelled","no_show","checked_out"].includes(status.toLowerCase());

export async function getCommercialWave1Policy(){
  const doc=await getSharedDocument(POLICY_SCOPE);const state=doc?.state;
  if(state&&typeof state==="object"&&!Array.isArray(state)&&(state as Partial<CommercialWave1Policy>).schemaVersion===1)return{policy:state as CommercialWave1Policy,revision:doc?.revision||0};
  return{policy:defaultCommercialWave1Policy(),revision:doc?.revision||0};
}

export async function saveCommercialWave1Policy(policy:CommercialWave1Policy,expectedRevision:number,updatedBy:string){
  const next:{policy:CommercialWave1Policy;errors:string[]}={policy:{...policy,schemaVersion:1,updatedAt:new Date().toISOString(),updatedBy},errors:[]};next.errors=commercialPolicyErrors(next.policy);if(next.errors.length)throw new Error(next.errors.join(" "));
  const saved=await saveSharedDocument(POLICY_SCOPE,next.policy,expectedRevision,updatedBy);if(!saved.ok)return{ok:false as const,current:saved.current};return{ok:true as const,document:saved.document,policy:next.policy};
}

export async function demandHistory(){const doc=await getSharedDocument(HISTORY_SCOPE);const state=doc?.state;if(state&&typeof state==="object"&&!Array.isArray(state)&&Array.isArray((state as Partial<DemandHistory>).snapshots))return{history:state as DemandHistory,revision:doc?.revision||0};return{history:{schemaVersion:1,snapshots:[]} as DemandHistory,revision:doc?.revision||0};}
export async function recordDemandSnapshot(snapshot:DemandSnapshot){
  if(!liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY_ID))throw new Error('Demand history collection requires the shared refresh.');
  const current=await demandHistory();const snapshots=current.history.snapshots.filter(row=>row.observedDate!==snapshot.observedDate);snapshots.push(snapshot);snapshots.sort((a,b)=>a.observedDate.localeCompare(b.observedDate));const next:{schemaVersion:1;snapshots:DemandSnapshot[]}={schemaVersion:1,snapshots:snapshots.slice(-35)};const saved=await saveSharedDocument(HISTORY_SCOPE,next,current.revision,"SYSTEM · Revenue demand snapshot");if(!saved.ok)throw new Error("Demand history changed during the shared refresh.");return next;
}

function dataRows(payload:unknown):Row[]{const root=rec(payload);if(Array.isArray(payload))return payload.map(rec).filter(Boolean) as Row[];if(!root)return[];if(Array.isArray(root.data))return root.data.map(rec).filter(Boolean) as Row[];const data=rec(root.data);if(data){for(const key of ["reservations","items","results"]){if(Array.isArray(data[key]))return arr(data[key]).map(rec).filter(Boolean) as Row[]}}for(const key of ["reservations","items","results"]){if(Array.isArray(root[key]))return arr(root[key]).map(rec).filter(Boolean) as Row[]}return[];}
async function cloudbedsRequest(params:Record<string,string|number|boolean>){const key=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!key)throw new Error("CLOUDBEDS_API_KEY is not configured.");const url=new URL(`${API_BASE}/getReservations`);url.searchParams.set("propertyID",PROPERTY_ID);for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));const response=await cloudbedsFetch(url,{cache:"no-store",headers:{accept:"application/json","x-api-key":key,"X-PROPERTY-ID":PROPERTY_ID}});if(!response.ok)throw new Error(`Cloudbeds private-room demand failed (${response.status}).`);return response.json() as Promise<unknown>;}
async function forwardReservationRows(from:string,to:string){const output:Row[]=[];for(let pageNumber=1;pageNumber<=10;pageNumber++){const payload=await cloudbedsRequest({checkInFrom:from,checkInTo:to,includeAllRooms:true,includeGuestsDetails:false,datesQueryMode:"rooms",pageNumber,pageSize:100});const rows=dataRows(payload);output.push(...rows);if(rows.length<100)break;}return output;}

export async function privateRoomReadModel(today:string,lookaheadDays:number,policy:CommercialWave1Policy["demand"]){
  if(!liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY_ID))throw new Error('Private-room collection requires the shared refresh.');
  const privateRooms=apapacho.rooms.filter(room=>room.kind==="PRIVATE"),privateIds=new Set(privateRooms.map(room=>room.id)),to=shiftDate(today,Math.max(1,Math.min(lookaheadDays,365)));
  const rows=await forwardReservationRows(today,to);const bookedByDate=new Map<string,Set<string>>(),unknownByDate=new Map<string,number>();
  for(const row of rows){const status=str(row,["status","reservationStatus"])||"unknown";if(!statusActive(status))continue;const checkIn=(str(row,["startDate","checkIn","checkInDate","checkinDate"])||"").slice(0,10),checkOut=(str(row,["endDate","checkOut","checkOutDate","checkoutDate"])||"").slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(checkIn)||!/^\d{4}-\d{2}-\d{2}$/.test(checkOut)||checkOut<=checkIn)continue;
    const assigned=[...arr(row.assigned),...arr(row.assignedRooms),...arr(row.rooms)].map(rec).filter(Boolean) as Row[];const mapped=new Set<string>();let unknown=0;
    for(const unit of assigned){const roomID=str(unit,["roomID","roomId","id"])||"",roomName=str(unit,["roomName","name","dormRoomName"])||"";const mapping=mapCloudbedsUnit(roomID,roomName);if(mapping.houseRoomId&&privateIds.has(mapping.houseRoomId))mapped.add(mapping.houseRoomId);else if(!mapping.houseRoomId)unknown+=1;}
    let cursor=checkIn;while(cursor<checkOut&&cursor<=to){if(cursor>=today){const set=bookedByDate.get(cursor)||new Set<string>();for(const id of mapped)set.add(id);bookedByDate.set(cursor,set);if(unknown)unknownByDate.set(cursor,(unknownByDate.get(cursor)||0)+unknown);}cursor=shiftDate(cursor,1);}
  }
  const rules=[...policy.privateRoomRules].sort((a,b)=>a.daysBefore-b.daysBefore),days:PrivateRoomDay[]=[];for(let i=0;i<=lookaheadDays;i++){const date=shiftDate(today,i),booked=bookedByDate.get(date)?.size||0,bookedPct=privateRooms.length?round(booked/privateRooms.length*100):0;const activeRule=rules.find(rule=>i<=rule.daysBefore)||null;const recommendation=policy.privateRoomPricingEnabled&&activeRule&&bookedPct<activeRule.maxBookedPct?{checkpointDaysBefore:activeRule.daysBefore,thresholdPct:activeRule.maxBookedPct,priceChangePct:activeRule.priceChangePct,reason:`Private rooms are ${bookedPct}% booked at T-${i}; published checkpoint is ${activeRule.maxBookedPct}% by T-${activeRule.daysBefore}. Recommend ${activeRule.priceChangePct}% price change for review.`}:null;days.push({date,daysOut:i,bookedRooms:booked,capacity:privateRooms.length,bookedPct,unknownAssignments:unknownByDate.get(date)||0,recommendation});}
  const performance=privateRooms.map(room=>{let bookedNights=0;for(const day of days)if(bookedByDate.get(day.date)?.has(room.id))bookedNights++;const availableNights=Math.max(0,days.length-bookedNights);return{houseRoomId:room.id,name:room.name,bookedNights,availableNights,occupancyPct:days.length?round(bookedNights/days.length*100):0};}).sort((a,b)=>b.occupancyPct-a.occupancyPct||a.name.localeCompare(b.name));
  return{days,performance,bookedRoomIdsByDate:Object.fromEntries([...bookedByDate].map(([date,ids])=>[date,[...ids]]))};
}

function startOfWeek(date:string){const d=new Date(`${date}T00:00:00Z`),day=d.getUTCDay()||7;d.setUTCDate(d.getUTCDate()-day+1);return d.toISOString().slice(0,10);}
export async function weekRevenue(today:string,report:typeof getCanonicalCloudbedsReporting){const start=startOfWeek(today),dates:Array<string>=[];for(let cursor=start;cursor<=today;cursor=shiftDate(cursor,1))dates.push(cursor);const reports=await Promise.all(dates.map(date=>report(date).catch(()=>null)));const values=reports.map(row=>row?.data.today.totalRevenue??null);return values.some(value=>value!==null)?round(values.reduce<number>((sum,value)=>sum+(value??0),0)):null;}

export type CommercialSourceInputs={asOf:string;date:string;management:CloudbedsManagementView;revenue:Awaited<ReturnType<typeof getRevenueStrategyReadModel>>;weekTotal:number|null;priorDayReport:CanonicalResult<CloudbedsRevenueReporting>|null;privateRooms:Awaited<ReturnType<typeof privateRoomReadModel>>|null;history:DemandHistory};
export async function getCommercialWave1ReadModel():Promise<CommercialWave1ReadModel>{
  const [source,current]=await Promise.all([(await import('./revenue-saved-inputs')).getSavedRevenueInputs(),getCommercialWave1Policy()]);
  const revenue=await getRevenueStrategyReadModel(source);
  return{...buildCommercialWave1ReadModel({...source,revenue},current),freshness:{state:source.freshness,confirmedAt:source.asOf,ageMs:source.ageMs}};
}
export function buildCommercialWave1ReadModel(source:CommercialSourceInputs,{policy,revision}:Awaited<ReturnType<typeof getCommercialWave1Policy>>):CommercialWave1ReadModel{
  const {asOf,date,management,revenue,weekTotal,priorDayReport}=source,policyErrors=commercialPolicyErrors(policy),policyActive=policy.status==="PUBLISHED"&&!policyErrors.length;
  const rules=[...policy.demand.privateRoomRules].sort((a,b)=>a.daysBefore-b.daysBefore),days=source.privateRooms?.days.slice(0,Math.min(policy.demand.lookaheadDays,60)+1).map(day=>{
    const activeRule=rules.find(rule=>day.daysOut<=rule.daysBefore)||null;
    const recommendation=policy.demand.privateRoomPricingEnabled&&activeRule&&day.bookedPct<activeRule.maxBookedPct?{checkpointDaysBefore:activeRule.daysBefore,thresholdPct:activeRule.maxBookedPct,priceChangePct:activeRule.priceChangePct,reason:`Private rooms are ${day.bookedPct}% booked at T-${day.daysOut}; published checkpoint is ${activeRule.maxBookedPct}% by T-${activeRule.daysBefore}. Recommend ${activeRule.priceChangePct}% price change for review.`}:null;
    return{...day,recommendation};
  })??[];
  const performance=source.privateRooms?apapacho.rooms.filter(room=>room.kind==='PRIVATE').map(room=>{const bookedNights=days.filter(day=>source.privateRooms!.bookedRoomIdsByDate[day.date]?.includes(room.id)).length;return{houseRoomId:room.id,name:room.name,bookedNights,availableNights:Math.max(0,days.length-bookedNights),occupancyPct:days.length?round(bookedNights/days.length*100):0}}).sort((a,b)=>b.occupancyPct-a.occupancyPct||a.name.localeCompare(b.name)):[];
  const privateRooms={days,performance};
  const prior=priorDayReport?.data,activeFinancial=policyActive?policy.financial:{...policy.financial,dailyRevenueTarget:null,weeklyRevenueTarget:null,monthlyRevenueTarget:null,adrYoYGrowthPct:null,revparYoYGrowthPct:null,revenueYoYGrowthPct:null};
  const targets=[evaluateTarget({id:"daily-revenue",label:"Today revenue",actual:management.today.totalRevenue,target:activeFinancial.dailyRevenueTarget}),evaluateTarget({id:"weekly-revenue",label:"Week-to-date revenue",actual:weekTotal,target:activeFinancial.weeklyRevenueTarget}),evaluateTarget({id:"monthly-revenue",label:"Month-to-date revenue",actual:management.monthToDate.totalRevenue,target:activeFinancial.monthlyRevenueTarget})];
  const growth=[evaluateGrowth({id:"revenue-yoy",label:"Revenue YoY · today",actual:management.today.totalRevenue,priorYear:prior?.today.totalRevenue??null,targetGrowthPct:activeFinancial.revenueYoYGrowthPct}),evaluateGrowth({id:"adr-yoy",label:"ADR YoY · today",actual:management.today.adr,priorYear:prior?.today.adr??null,targetGrowthPct:activeFinancial.adrYoYGrowthPct}),evaluateGrowth({id:"revpar-yoy",label:"RevPAR YoY · today",actual:management.today.revpar,priorYear:prior?.today.revpar??null,targetGrowthPct:activeFinancial.revparYoYGrowthPct}),evaluateGrowth({id:"adr-mtd-yoy",label:"ADR YoY · MTD",actual:management.monthToDate.adr,priorYear:prior?.monthToDate.adr??null,targetGrowthPct:activeFinancial.adrYoYGrowthPct}),evaluateGrowth({id:"revpar-mtd-yoy",label:"RevPAR YoY · MTD",actual:management.monthToDate.revpar,priorYear:prior?.monthToDate.revpar??null,targetGrowthPct:activeFinancial.revparYoYGrowthPct})];
  const payback=policy.financial.investmentPayback,amount=payback.investmentAmount,repaid=payback.repaidToDate,remaining=amount!==null&&repaid!==null?Math.max(0,round(amount-repaid)):null,progressPct=amount&&repaid!==null?round(Math.min(100,repaid/amount*100)):null,daysToTarget=payback.targetDate?Math.max(0,daysBetween(date,payback.targetDate)):null,requiredPerDay=remaining!==null&&daysToTarget!==null&&daysToTarget>0?round(remaining/daysToTarget):remaining===0?0:null;
  const currentSnapshot:DemandSnapshot={observedDate:date,observedAt:asOf,days:revenue.inventory.slice(0,policy.demand.lookaheadDays+1).map(day=>({date:day.date,bookedUnits:day.bookedUnits,occupancyPct:day.occupancyPct}))};const previous=source.history.snapshots.filter(row=>row.observedDate<date).sort((a,b)=>b.observedDate.localeCompare(a.observedDate))[0]||null;const activeDemand=policyActive?policy.demand:{...policy.demand,pickupAlertUnits:null,pickupAlertPctPoints:null,highSeasonOccupancyPct:null,lowSeasonOccupancyPct:null};const pickup=evaluatePickup(currentSnapshot,previous,activeDemand),pickupAlerts=pickup.filter(row=>row.alert);
  const next14=revenue.inventory.filter(day=>day.date>=date).slice(0,14),averageOccupancyNext14=next14.length?round(next14.reduce((sum,day)=>sum+day.occupancyPct,0)/next14.length):null;let seasonSignal:CommercialWave1ReadModel["demand"]["seasonSignal"]="NOT_CONFIGURED";if(policyActive&&(activeDemand.highSeasonOccupancyPct!==null||activeDemand.lowSeasonOccupancyPct!==null)&&averageOccupancyNext14!==null){seasonSignal=activeDemand.highSeasonOccupancyPct!==null&&averageOccupancyNext14>=activeDemand.highSeasonOccupancyPct?"HIGH_SEASON_CANDIDATE":activeDemand.lowSeasonOccupancyPct!==null&&averageOccupancyNext14<=activeDemand.lowSeasonOccupancyPct?"LOW_SEASON_CANDIDATE":"NO_SWITCH";}
  const warnings=[...revenue.warnings];if(!source.privateRooms)warnings.push('Private-room demand unavailable in the saved source; no zero occupancy is inferred.');if(!policyActive)warnings.unshift(policy.status==="DRAFT"?"Wave 1 target policy is still DRAFT. Values are visible for setup, but no target or demand threshold is treated as active until published.":"Wave 1 target policy is not active.");if(!previous)warnings.push("Demand pickup history starts now. Spike detection needs at least one earlier daily snapshot before it can compare pickup.");if(privateRooms.days.some(day=>day.unknownAssignments))warnings.push("Some forward reservations could not be mapped to an exact physical room. Private-room pricing signals use only verified private-room assignments.");
  return{ok:true,asOf,date,policy,policyRevision:revision,policyActive,policyErrors,source:{financial:"Cloudbeds Daily Financial + PMS Management",demand:"Cloudbeds forward inventory + House OS daily demand snapshots",privateRooms:"Cloudbeds assigned physical units reconciled to Apapacho room map",mutationBoundary:"RECOMMEND ONLY · no automatic rate, reservation or inventory mutation"},financial:{currency:management.currency,targets,growth,investment:{enabled:payback.enabled,investmentAmount:amount,repaidToDate:repaid,remaining,progressPct,targetDate:payback.targetDate,requiredPerDay},actuals:{todayRevenue:management.today.totalRevenue,weekRevenue:weekTotal,monthRevenue:management.monthToDate.totalRevenue,todayAdr:management.today.adr,todayRevpar:management.today.revpar,monthAdr:management.monthToDate.adr,monthRevpar:management.monthToDate.revpar}},demand:{forwardDays:revenue.inventory.length,averageOccupancyNext14,seasonSignal,pickup,pickupAlerts,upgradeOpportunities:revenue.upgradeOpportunities,eventCheckpoints:revenue.eventCheckpoints,privateRoomDays:privateRooms.days,privateRoomPerformance:privateRooms.performance,warnings}};
}
