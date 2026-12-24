import {getSharedDocumentRaw} from './house-store';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
import {LIVE_RETAIN_MS} from './live-source-policy';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {STAFF_OVERVIEW_PROPERTY as propertyId} from '@/domain/staff-overview';
import type {HistoricalFlows} from '@/domain/cloudbeds-display';

// Only used after the operational reader has failed closed. Never issue a provider read.
export async function readHistoricalPms(date:string,calendarDate=date){
 const doc=await getSharedDocumentRaw(`canonical:${propertyId}:pms-today`);
 const row=doc?.state as {schemaVersion:number;propertyId:string;domain:string;source:string;serviceDate:string;syncedAt:string;data:CloudbedsTodaySnapshot}|undefined;
 const data=row?.data,stamp=Date.parse(row?.syncedAt??'');
 if(row?.schemaVersion!==1||row.propertyId!==propertyId||row.domain!=='pms-today'||row.source!=='CLOUDBEDS_PMS'||
    (row.serviceDate!==date&&row.serviceDate!==calendarDate)||data?.source!=='cloudbeds'||data.property?.id!==propertyId||data.date!==row.serviceDate||data.ok!==true||data.asOf!==row.syncedAt||
    !Number.isFinite(stamp)||Date.now()-stamp<=LIVE_RETAIN_MS||birthdayCalendarDate(data.asOf)!==data.date)return null;
 return data;
}

export async function historicalFlows(date:string):Promise<HistoricalFlows|undefined>{
 const saved=await readHistoricalPms(date);
 if(!saved?.counts)return;
 const {arrivals,departures,pendingArrivalUnits,pendingDepartureUnits}=saved.counts;
 if([arrivals,departures,pendingArrivalUnits,pendingDepartureUnits].some(n=>!Number.isSafeInteger(n)||n<0))return;
 return {date,asOf:saved.asOf,arrivals,departures,pendingArrivalUnits,pendingDepartureUnits};
}
