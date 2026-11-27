import {eventResultsSnapshot,sameEventResults,type EventResultsSnapshot} from './event-results-draft';
import {eventResultsScopeSnapshot,type EventResultsSaveScope} from './event-results-feedback';
import type {EventPlan} from './tools';
import {eventSaveRequestId} from './event-save-intent';

export type PendingEventResultsSave={
 version:1;identity:string;eventId:string;planId:string;date:string;scope:EventResultsSaveScope;
 submitted:EventPlan;requested:EventResultsSnapshot;baseline:EventResultsSnapshot;
 requestId?:string;intentHash?:string;input?:Record<string,unknown>;
 receipt?:{revision:number;snapshot:EventResultsSnapshot};
};
const record=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
/** This is only a browser recovery reference, never write authority. */
export function pendingEventResultsSave(value:unknown,identity:string,eventId:string,planId:string,date:string):PendingEventResultsSave|null{
 if(!record(value)||value.version!==1||value.identity!==identity||value.eventId!==eventId||value.planId!==planId||value.date!==date||!['all','results','debrief'].includes(String(value.scope))||!record(value.submitted)||value.submitted.id!==planId||value.submitted.eventId!==eventId||!record(value.requested)||!record(value.baseline))return null;
 if(value.receipt!==undefined&&(!record(value.receipt)||!Number.isSafeInteger(value.receipt.revision)||(value.receipt.revision as number)<0||!record(value.receipt.snapshot)))return null;
 if(value.requestId!==undefined&&(!eventSaveRequestId(value.requestId)||typeof value.intentHash!=='string'||!/^[a-f0-9]{64}$/.test(value.intentHash)||!record(value.input)||value.input.requestId!==value.requestId))return null;
 return value as PendingEventResultsSave;
}
const withoutAttribution=(value:unknown):unknown=>Array.isArray(value)?value.map(withoutAttribution):record(value)?Object.fromEntries(Object.entries(value).filter(([key])=>key!=='humanAttribution').map(([key,v])=>[key,withoutAttribution(v)])):value;
/** Compare recorded values without inventing a receipt. Changed verified manual
 * facts receive the authenticated actor/time on the server. Source facts retain
 * their exact source evidence; no value, verification or source is discarded. */
export function pendingEventResultsMatch(pending:PendingEventResultsSave,canonical:EventPlan,actorName:string){
 if(canonical.id!==pending.planId||canonical.eventId!==pending.eventId)return false;
 if(pending.receipt)return sameEventResults(eventResultsScopeSnapshot(pending.receipt.snapshot,pending.scope),eventResultsScopeSnapshot(canonical,pending.scope));
 const wanted=structuredClone(pending.requested),saved=structuredClone(eventResultsSnapshot(canonical));
 if(pending.scope!=='debrief'){
  for(const [key,fact] of Object.entries(wanted.performance?.facts??{})){
   if(key==='humanAttribution'||!record(fact))continue;
   const actual=(saved.performance?.facts as unknown as Record<string,unknown>|undefined)?.[key];
   if(!record(actual))return false;
   const prior=(pending.baseline.performance?.facts as unknown as Record<string,unknown>|undefined)?.[key];
   if(fact.verification!=='UNKNOWN'&&!(key==='FULL_NIGHT_BAR_REVENUE'&&fact.verification==='VERIFIED_SOURCE')&&!sameEventResults(withoutAttribution(fact),withoutAttribution(prior))){
    if(actual.actor!==actorName||typeof actual.recordedAt!=='string'||!Number.isFinite(Date.parse(actual.recordedAt)))return false;
    delete (fact as Record<string,unknown>).actor;delete (fact as Record<string,unknown>).recordedAt;
    delete actual.actor;delete actual.recordedAt;
   }
  }
  for(const value of [wanted,saved])if(value.performance?.facts&&Object.keys(value.performance.facts).filter(key=>key!=='humanAttribution').length===0)delete value.performance.facts;
 }
 return sameEventResults(withoutAttribution(eventResultsScopeSnapshot(wanted,pending.scope)),withoutAttribution(eventResultsScopeSnapshot(saved,pending.scope)));
}
