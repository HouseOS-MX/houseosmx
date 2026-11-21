import type {CloudbedsTodaySnapshot} from './cloudbeds';
import type {CloudbedsDobSnapshot} from './cloudbeds-dob-snapshot';
import type {GuestSignal} from './cloudbeds-guest-intelligence';
import {projectCurrentDobCoverage} from './cloudbeds-dob-coverage';
import {frontDeskDobCoverage} from '@/domain/front-desk-dob-coverage';
import {birthdayCalendarDate} from '@/domain/birthday-activation';

/** A dated copy of the existing DOB report total, not all-day unique presence,
 * birthday completeness, readiness, or a renewed live source confirmation. */
export type DobReportedPopulation={schemaVersion:1;propertyId:string;sourceDate:string;basis:'SAVED_DOB_REPORT_TOTAL_V1';guestCount:number;populationAsOf:string;observedAt:string;provenance:{projection:'projectCurrentDobCoverage';pms:'pms-today';profiles:'guests-current-v5';profileAsOf:string}};

export function validDobReportedPopulation(value:DobReportedPopulation|undefined,date:string,propertyId:string,now=Date.now()):value is DobReportedPopulation{
 if(!value||value.schemaVersion!==1||value.propertyId!==propertyId||value.sourceDate!==date||value.basis!=='SAVED_DOB_REPORT_TOTAL_V1'||!Number.isSafeInteger(value.guestCount)||value.guestCount<0)return false;
 const at=Date.parse(value.populationAsOf),seen=Date.parse(value.observedAt),profile=Date.parse(value.provenance?.profileAsOf);
 return Number.isFinite(at)&&Number.isFinite(seen)&&Number.isFinite(profile)&&at<=seen&&profile<=seen&&seen<=now&&birthdayCalendarDate(value.populationAsOf)===date&&value.provenance?.projection==='projectCurrentDobCoverage'&&value.provenance.pms==='pms-today'&&value.provenance.profiles==='guests-current-v5';
}

export function latestDobReportedPopulation(values:Array<DobReportedPopulation|undefined>,date:string,propertyId:string,now=Date.now()){
 return values.filter((v):v is DobReportedPopulation=>validDobReportedPopulation(v,date,propertyId,now)).sort((a,b)=>Date.parse(b.populationAsOf)-Date.parse(a.populationAsOf)||Date.parse(b.observedAt)-Date.parse(a.observedAt))[0];
}

/** Pure projection of inputs already loaded by the existing shared producer.
 * Capture only while the live report would accept its population. Later archive
 * reads preserve the original clock rather than treating this as CURRENT. */
export function captureDobReportedPopulation(input:{propertyId:string;today:CloudbedsTodaySnapshot|undefined;snapshot:CloudbedsDobSnapshot;profiles:GuestSignal[];profile?:{date:string;asOf:string}},now=Date.now()):DobReportedPopulation|undefined{
 const {propertyId,today,snapshot,profiles,profile}=input;
 if(!today||today.property?.id!==propertyId||today.date!==snapshot.date||profile?.date!==snapshot.date||!Number.isFinite(Date.parse(profile.asOf))||Date.parse(profile.asOf)>now)return;
 const coverage=projectCurrentDobCoverage(today,snapshot,profiles,profile.asOf).coverage;
 const view=frontDeskDobCoverage({date:snapshot.date,guestDataCoverage:{dobCoverage:coverage}},snapshot.date,now);
 if(!view.value)return;
 const result:DobReportedPopulation={schemaVersion:1,propertyId,sourceDate:snapshot.date,basis:'SAVED_DOB_REPORT_TOTAL_V1',guestCount:view.value.expectedGuests,populationAsOf:view.value.populationAsOf!,observedAt:new Date(now).toISOString(),provenance:{projection:'projectCurrentDobCoverage',pms:'pms-today',profiles:'guests-current-v5',profileAsOf:profile.asOf}};
 return validDobReportedPopulation(result,snapshot.date,propertyId,now)?result:undefined;
}
