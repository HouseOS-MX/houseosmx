'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {DobDetailResponse} from '@/components/BirthdayCoverageBridge';
import {frontDeskDobCoverage} from '@/domain/front-desk-dob-coverage';
import {chooseDobCoverage} from '@/lib/overview-guest-intelligence-client';
import type {CurrentDobCoverage} from '@/server/cloudbeds-dob-population';

export const DOB_DETAIL_TIMEOUT_MS=15000;
const OPTIONAL_TIMEOUT_MS=6000;
const PROPERTY_ID='8335835769864192';
type Reference={dobCoverage?:CurrentDobCoverage};
type State={scope:string;detail:DobDetailResponse|null;loading:boolean;error:string|null;denied:boolean};
type Flight={controller:AbortController;scope:string;sequence:number};
type Options={open:boolean;enabled:boolean;scope:string;date:string;referenceCoverage?:Reference;onDetail?:(detail:DobDetailResponse)=>void};

function valid(detail:DobDetailResponse|null,date:string){
 return detail?.date===date&&Boolean(frontDeskDobCoverage({date,guestDataCoverage:detail.coverage},date,Date.now()).value);
}
function basis(coverage:Reference){return JSON.stringify([coverage.dobCoverage?.populationAsOf,coverage.dobCoverage?.dobEvidenceAsOf,coverage.dobCoverage?.dobAttemptAsOf])}
function validate(body:DobDetailResponse,date:string){
 if(body?.date!==date)throw Error('DOB details are unavailable for the current calendar date. Reopen details.');
 if(body?.propertyId!==PROPERTY_ID||!valid(body,date)||!Array.isArray(body.missingGuests)||body.identifiedMissingCount!==body.missingGuests.length||body.missingGuests.length!==body.coverage.dobCoverage?.dobIdentifiedMissing||body.unattributedMissingCount!==body.coverage.dobCoverage?.dobUnresolved||body.missingGuests.some(row=>!row.reservationID||!row.guestName||row.dobStatus!=='MISSING'))throw Error('Canonical DOB details are incomplete or no longer current. Retry DOB details.');
 return body;
}
async function read(url:string,controller:AbortController,milliseconds:number){
 let timer:ReturnType<typeof setTimeout>|undefined;
 let abort:()=>void=()=>{};
 const stopped=new Promise<never>((_,reject)=>{
  abort=()=>reject(new DOMException('DOB detail read cancelled.','AbortError'));
  controller.signal.addEventListener('abort',abort,{once:true});
  timer=setTimeout(()=>{reject(Error('DOB details timed out. Retry DOB details.'));controller.abort()},milliseconds);
 });
 try{
  return await Promise.race([fetch(url,{cache:'no-store',signal:controller.signal}).then(async response=>{
   const body=await response.json().catch(()=>null);
   if(response.status===401||response.status===403)throw Object.assign(Error(body?.error||'DOB detail access is no longer authorized.'),{denied:true});
   if(!response.ok||!body?.ok)throw Error(body?.error||'DOB details unavailable. Retry DOB details.');
   return body;
  }),stopped]);
 }finally{clearTimeout(timer);controller.signal.removeEventListener('abort',abort)}
}

/** One cancellable request per open access/date lifetime; no persistent guest cache. */
export function useDobDetails(options:Options){
 const {open,enabled,scope,date}=options;
 const live=useRef(options);live.current=options;
 const sequence=useRef(0),main=useRef<Flight|null>(null),optional=useRef<Flight|null>(null);
 const lifetime=useRef(scope);
 const [state,setState]=useState<State>({scope,detail:null,loading:false,error:null,denied:false});
 const [,tick]=useState(0);
 const active=(flight:Flight)=>!flight.controller.signal.aborted&&live.current.scope===flight.scope&&live.current.open&&live.current.enabled&&sequence.current===flight.sequence;
 const refresh=useCallback(()=>{
  if(!open||!enabled||main.current)return;
  optional.current?.controller.abort();optional.current=null;
  const flight={controller:new AbortController(),scope,sequence:++sequence.current};main.current=flight;
  setState(previous=>{
   const retained=previous.scope===scope&&valid(previous.detail,date)?previous.detail:null;
   return{scope,detail:retained?.attributionStatus==='PENDING'?{...retained,attributionStatus:'UNAVAILABLE'}:retained,loading:true,error:null,denied:false};
  });
  void read('/api/integrations/cloudbeds/dob-missing?date='+encodeURIComponent(date),flight.controller,DOB_DETAIL_TIMEOUT_MS).then((value)=>{
   if(!active(flight))return;
   const body=validate(value as DobDetailResponse,date);
   if(chooseDobCoverage(live.current.referenceCoverage,body.coverage)!==body.coverage)throw Error('Current DOB population changed. Refresh DOB details to read the newer canonical state.');
   setState(previous=>({scope,detail:previous.scope===scope&&previous.detail&&basis(previous.detail.coverage)===basis(body.coverage)?{...body,missingGuests:body.missingGuests.map(row=>({...row,checkInAudit:previous.detail!.missingGuests.find(old=>old.reservationID===row.reservationID&&old.guestID===row.guestID)?.checkInAudit??row.checkInAudit})),tracking:previous.detail.tracking,governedRequirement:previous.detail.governedRequirement,metadataAsOf:previous.detail.metadataAsOf}:body,loading:false,error:null,denied:false}));
   live.current.onDetail?.(body);
   // Optional attribution/configuration is read only after the guest list is ready.
   const extra={...flight,controller:new AbortController()};optional.current=extra;
   void read('/api/integrations/cloudbeds/dob-missing?view=attribution&date='+encodeURIComponent(date),extra.controller,OPTIONAL_TIMEOUT_MS).then(context=>{
    if(!active(extra))return;
    if(context.propertyId!==PROPERTY_ID||context.date!==date||JSON.stringify([context.basis?.populationAsOf,context.basis?.dobEvidenceAsOf,context.basis?.dobAttemptAsOf])!==basis(body.coverage))throw Error('Optional attribution belongs to a different population.');
    setState(previous=>previous.scope!==scope||!previous.detail?previous:{...previous,detail:{...previous.detail,attributionStatus:context.attributionStatus,metadataAsOf:context.asOf,tracking:context.tracking,governedRequirement:context.governedRequirement,missingGuests:previous.detail.missingGuests.map(row=>({...row,checkInAudit:context.actors?.[row.reservationID]??row.checkInAudit}))}});
   }).catch(error=>{
    if(live.current.scope!==scope||!live.current.open||!live.current.enabled||sequence.current!==extra.sequence)return;
    if(error?.denied){setState({scope,detail:null,loading:false,error:error.message,denied:true});return;}
    setState(previous=>previous.scope===scope&&previous.detail?{...previous,detail:{...previous.detail,attributionStatus:'UNAVAILABLE',tracking:previous.detail.tracking.status==='NOT_CHECKED'?{status:'UNAVAILABLE',detail:'Optional tracking read unavailable; configuration is unchanged.'}:previous.detail.tracking,optionalError:'Optional check-in attribution is unavailable; the DOB list is unchanged.'}}:previous);
   }).finally(()=>{if(optional.current===extra)optional.current=null});
  }).catch(error=>{
   // A timeout aborts its controller but still needs visible failure feedback.
   if(live.current.scope!==scope||!live.current.open||!live.current.enabled||sequence.current!==flight.sequence)return;
   setState(previous=>({scope,detail:!error?.denied&&previous.scope===scope&&valid(previous.detail,date)?previous.detail:null,loading:false,error:error instanceof Error?error.message:'DOB details unavailable. Retry DOB details.',denied:Boolean(error?.denied)}));
  }).finally(()=>{if(main.current===flight)main.current=null});
 },[open,enabled,scope,date]);
 useEffect(()=>{
  const abort=()=>{main.current?.controller.abort();optional.current?.controller.abort();main.current=null;optional.current=null;sequence.current++};
  if(lifetime.current!==scope){lifetime.current=scope;setState({scope,detail:null,loading:false,error:null,denied:false})}
  if(open&&enabled)refresh();
  return abort;
 },[open,enabled,scope,refresh]);
 const detail=enabled&&state.scope===scope&&valid(state.detail,date)?state.detail:null;
 useEffect(()=>{
  const expiry=Date.parse(state.detail?.coverage.dobCoverage?.populationAsOf??'')+600001-Date.now();
  if(!Number.isFinite(expiry)||expiry<=0)return;
  const timer=setTimeout(()=>tick(value=>value+1),expiry);return()=>clearTimeout(timer);
 },[state.detail]);
 return{detail,loading:open&&enabled&&(state.scope!==scope||state.loading),error:state.scope===scope?state.error??(state.detail&&!detail?'Current in-house confirmation expired. Refresh DOB details.':null):null,denied:state.scope===scope&&state.denied,refresh};
}
