'use client';
import {useDeferInitialDashboardRead} from '@/lib/front-desk-startup';
import {useEffect,useState,type ReactNode} from 'react';
import {useAccessSession} from './AccessGate';
import {useFrontDeskMilestone} from '@/lib/front-desk-startup';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {readFrontDeskSource} from '@/lib/front-desk-source-read';
import {retainHouseCondition,CONTROL_CONFIRMATION_MAX_MS} from '@/domain/overview-display-continuity';
import type {HouseConditionSnapshot} from './HouseConditionCard';
import {FrontDeskGuestExperience} from './FrontDeskGuestExperience';
import {canonicalHousekeepingActionDateAllowed} from '@/domain/housekeeping-day-view';

function validSnapshot(value:unknown):value is HouseConditionSnapshot{
 if(!value||typeof value!=='object')return false;
 const snapshot=value as HouseConditionSnapshot;
 for(const section of [snapshot.condition,snapshot.priorities]){
  if(!section||!['CURRENT','LAST_CONFIRMED','INCOMPLETE','UNAVAILABLE','RESTRICTED'].includes(section.state)||typeof section.source!=='string')return false;
  if(section.asOf!==null&&(!Number.isFinite(Date.parse(section.asOf))||Date.parse(section.asOf)>Date.now()))return false;
  if(['CURRENT','LAST_CONFIRMED'].includes(section.state)&&(!section.asOf||!section.data))return false;
 }
 const condition=snapshot.condition.data,priorities=snapshot.priorities.data;
 if(priorities&&(!['COMPLETE','INCOMPLETE','UNAVAILABLE'].includes(priorities.population)||['active','atRisk','criticalAtRisk','overdue','escalated','verificationRequired','governed','sourceTruth','governanceGaps','ambiguous'].some(key=>typeof priorities[key as keyof typeof priorities]!=='number'||!Number.isFinite(priorities[key as keyof typeof priorities])||Number(priorities[key as keyof typeof priorities])<0)))return false;
 if(condition&&(!['STABLE','ATTENTION_REQUIRED','ACTION_REQUIRED','INCOMPLETE'].includes(condition.condition)||!['COMPLETE','PROVISIONAL','LAST_CONFIRMED','PARTIAL','INCOMPLETE'].includes(condition.dataHealth)||typeof condition.reason!=='string'))return false;
 if(priorities&&(!['COMPLETE','INCOMPLETE','UNAVAILABLE'].includes(priorities.population)||['active','atRisk','criticalAtRisk','overdue','escalated','verificationRequired','governed','sourceTruth','governanceGaps','ambiguous'].some(key=>{const n=priorities[key as keyof typeof priorities];return typeof n!=='number'||!Number.isFinite(n)||n<0})))return false;
 const controls=condition?.controls;
 if(controls&&(!['LIVE','LOADING','FAILED'].includes(controls.pmsStatus)||!Number.isFinite(controls.blockedBeds)||([['exceptions',['active','critical']],['maintenance',['active','critical']],['event',['recorded','required','atRisk','blockers']],['turnover',['total','atRisk','inspectionDue']]] as const).some(([name,keys])=>!controls[name]||keys.some(key=>{const n=(controls[name] as unknown as Record<string,unknown>)[key];return typeof n!=='number'||!Number.isFinite(n)||n<0}))))return false;
 return true;
}

/** Visible saved House condition. Optional enrichment
 * never owns or delays the core PMS, occupancy or inspection reader. */
export function FrontDeskSavedHouseContext({scope,children,preflights}:{scope:string;preflights?:import('@/domain/house-preflights').PreflightList;children?:ReactNode}){
 const {profile,verification}=useAccessSession();
 const allowed=verification==='AUTHENTICATED'&&!!profile&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'HOUSE_STATE_VIEW')&&hasPermission(profile,'STAFF_OVERVIEW_VIEW');
 const waiting=useDeferInitialDashboardRead();
 const [stored,setStored]=useState<{scope:string;snapshot:HouseConditionSnapshot|null;failed:boolean;attempted:boolean;loading:boolean;outage?:boolean}>({scope,snapshot:null,failed:false,attempted:false,loading:true});
 const [,expire]=useState(0);
 useFrontDeskMilestone('condition',!allowed||(stored.scope===scope&&stored.attempted));
 useEffect(()=>{
  let active=true,inFlight=false;const controller=new AbortController();setStored({scope,snapshot:null,failed:!allowed,attempted:!allowed,loading:allowed});
  if(!allowed||waiting)return;
  const load=async()=>{if(inFlight)return;inFlight=true;try{
   const response=await readFrontDeskSource<{ok:boolean;date:string;source?:string;property?:{id:string};houseCondition?:unknown}>('/api/integrations/cloudbeds/today?houseCondition=1',controller.signal);
   if(response.status===503||response.status===401||response.status===403){
    const outage=response.status===503&&response.body?.source==='cloudbeds';
    if(active)setStored(previous=>({scope,snapshot:outage&&previous.scope===scope?previous.snapshot:null,
     failed:true,attempted:true,loading:false,outage}));
    return;
   }
   if(!response.ok||!response.body.ok||response.body.property?.id!=='8335835769864192'||!canonicalHousekeepingActionDateAllowed(response.body.date))throw Error('Saved House context unavailable.');
   const incoming=response.body.houseCondition;
   if(incoming!=null&&!validSnapshot(incoming))throw Error('Saved House context is unconfirmed.');
   if(active)setStored(previous=>({scope,snapshot:retainHouseCondition(previous.scope===scope?previous.snapshot:null,incoming??null,Date.now()),failed:!incoming,attempted:true,loading:false}));
  }catch{if(active)setStored(previous=>({...previous,scope,failed:true,attempted:true,loading:false}));}finally{inFlight=false}};
  void load();const timer=setInterval(()=>void load(),60000);return()=>{active=false;controller.abort();clearInterval(timer)};
 },[scope,allowed,waiting]);
 const current=stored.scope===scope?stored:null,snapshot=retainHouseCondition(null,current?.snapshot??null,Date.now());
 const stamp=current?.snapshot?.condition.asOf;
 useEffect(()=>{const remaining=Date.parse(stamp||'')+CONTROL_CONFIRMATION_MAX_MS+1-Date.now();if(!Number.isFinite(remaining)||remaining<=0)return;const timer=setTimeout(()=>expire(n=>n+1),remaining);return()=>clearTimeout(timer)},[stamp,scope]);
 const source={state:!snapshot||!['CURRENT','LAST_CONFIRMED'].includes(snapshot.condition.state)?'UNAVAILABLE' as const:current?.failed||snapshot.condition.state==='LAST_CONFIRMED'?'LAST_CONFIRMED' as const:'CURRENT' as const,value:snapshot,lastConfirmedValue:snapshot,lastConfirmedAt:snapshot?.condition.asOf??null,lastAttemptAt:null,latestAttempt:current?.attempted?(current.failed?'FAILED' as const:'SUCCESS' as const):null,error:current?.failed?'House context could not be reconfirmed with the current access and source.':'',loading:current?.loading??allowed};
 return <FrontDeskGuestExperience outage={allowed&&current?.outage} preflights={preflights} snapshot={snapshot} source={source}>{children}</FrontDeskGuestExperience>;
}
