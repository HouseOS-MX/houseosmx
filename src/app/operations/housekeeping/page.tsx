"use client";
import {useHandoverDestination} from '@/lib/use-handover-destination';
import view from "@/app/operations/room-work.module.css";
import review from "@/app/operations/operations-review.module.css";

import {useStaffDraft,staffDraftField} from '@/lib/use-staff-draft';
import {useEffect,useMemo,useRef,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {roomMoveBlockContext} from '@/domain/room-move-handoff';
import {openBedBlockUnitIds} from "@/domain/front-desk-controls";
import {departureQueuePresentation,partitionDepartureQueue} from '@/domain/front-desk-queue-presentation';
import {housekeepingWorkDateAllowed} from '@/domain/housekeeping-day-view';
import {TurnoverGovernanceNotice} from "@/components/TurnoverGovernanceNotice";
import {turnoverGovernanceIssue,turnoverGovernanceReason} from "@/domain/turnover-governance";
import {cloudbedsRequirementSourceRef,compareCloudbedsWork,defaultCloudbedsWorkState,mergeCloudbedsWorkRecords,normalizeCloudbedsWorkState,workLocation,workRisk,workTitle,type CloudbedsWorkItem,type CloudbedsWorkQueue,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import {workAfterCleaningClearance} from '@/domain/cleaning-obstruction';
import {CleaningObstructionControl,type ObstructionDraft} from '@/components/CleaningObstructionControl';
import {checkCleaningSave,type CleaningSaveReceipt} from '@/lib/housekeeping-confirmation';
import {getClientSecuritySnapshot,isClientSecurityCurrent,subscribeClientSecurity} from '@/lib/client-security-context';

import {useTeamExperienceAction} from '@/lib/use-team-experience-action';
import {useTeamExperienceScreen} from '@/lib/use-team-experience-screen';
import type {ExperienceToken} from '@/lib/team-experience';

const riskLabel=(risk:ReturnType<typeof workRisk>)=>risk==="OVERDUE"?"OVERDUE":risk==="CRITICAL"?"≤30 MIN":risk==="AT_RISK"?"≤90 MIN":risk==="ATTENTION"?"≤3 H":risk==="ON_TRACK"?">3 H · ON TRACK":"NO ARRIVAL DEADLINE";
const riskOrder={OVERDUE:0,CRITICAL:1,AT_RISK:2,ATTENTION:3,ON_TRACK:4,NO_DEADLINE:5} as const;

type RoomGroup={key:string;floor:number|null;roomNumber:number|null;roomName:string;items:CloudbedsWorkItem[];sameDay:number};
type Stage="cleaning"|"inspection";
type ItemAction={action:"START"|"SUBMIT";busy:boolean;optimistic?:CloudbedsWorkState;error?:string;notice?:string;committed?:boolean;unconfirmed?:boolean;checking?:boolean;receipt?:CleaningSaveReceipt};
const groupKey=(item:CloudbedsWorkItem)=>item.houseRoomId||`${item.floor??"x"}-${item.houseRoomNumber??item.roomID??item.id}`;
const roomName=(item:CloudbedsWorkItem)=>item.houseRoomName||item.roomName||"Unmapped room";

export default function HousekeepingPage(){
  const {state,addAudit}=useHouseRuntime();
  const timing=useTeamExperienceAction('CLEANING'),tokens=useRef(new Map<string,ExperienceToken|null>()),visibleActions=useRef<Record<string,ItemAction>>({});
  const renderedSecurity=getClientSecuritySnapshot();
  const [queue,setQueue]=useState<CloudbedsWorkQueue|null>(null);
  const [error,setError]=useState("");
  const [locallyBlocked,setLocallyBlocked]=useState<Set<string>>(new Set());
  useEffect(()=>{setLocallyBlocked(current=>new Set([...current].filter(id=>!state.cleaningObstructions?.some(row=>row.unitId===id&&row.status==='CLEARED'&&!state.cleaningObstructions?.some(active=>active.unitId===id&&active.status==='OPEN')))));},[state.cleaningObstructions]);
  const [itemActions,setItemActions]=useState<Record<string,ItemAction>>({});
  const pendingActions=useRef(new Set<string>());
  const unconfirmedActions=useRef(new Set<string>());
  useEffect(()=>{const stop=subscribeClientSecurity(()=>{setServerWork({});setServerRevisions({});setItemActions({});pendingActions.current.clear();unconfirmedActions.current.clear();});return()=>{stop();};},[]);
  const actionDate=useRef(state.operatingDate);actionDate.current=queue?.date||state.operatingDate;
  const [mobileStage,setMobileStage]=useState<Stage>("cleaning");
  const [serverWork,setServerWork]=useState<Record<string,CloudbedsWorkState>>({});
  const [serverRevisions,setServerRevisions]=useState<Record<string,number>>({});
  const sharedDate=queue?.date||state.operatingDate;
  const obstructionDraft=useStaffDraft("housekeeping-observations:"+sharedDate);
  const [obstructionDrafts,setObstructionDrafts]=staffDraftField<Record<string,ObstructionDraft>>(obstructionDraft,"observations",{});
  const {work:remoteWork,sync}=useCloudbedsWorkState(sharedDate);
  const canonicalWork=useMemo(()=>workAfterCleaningClearance(queue?.turnover||[],mergeCloudbedsWorkRecords(remoteWork,serverWork,{remoteRevision:sync.revision,revisions:serverRevisions}),state.cleaningObstructions||[]),[queue,remoteWork,serverWork,serverRevisions,sync.revision,state.cleaningObstructions]);
  const work=useMemo(()=>{const next={...canonicalWork};for(const [id,pending] of Object.entries(itemActions))if(pending.busy&&pending.optimistic)next[id]=pending.optimistic;return next;},[canonicalWork,itemActions]);
  const blockedUnitIDs=useMemo(()=>new Set([...openBedBlockUnitIds(state.guestCases,queue?roomMoveBlockContext(queue,work):undefined),...(queue?.physicalBlocks?.status==='CURRENT'?queue.physicalBlocks.unitIds:queue?.physicalBlocks?.status==='UNAVAILABLE'?queue.turnover.flatMap(item=>item.roomID?[item.roomID]:[]):[]),...(state.cleaningObstructions||[]).filter(row=>row.status==='OPEN').map(row=>row.unitId)]),[state.guestCases,state.cleaningObstructions,queue,work]);

  useEffect(()=>{
    let active=true,pending=false;
    setQueue(null);
    setServerWork({});setServerRevisions({});setItemActions({});pendingActions.current.clear();unconfirmedActions.current.clear();
    const load=()=>{
      if(pending)return;pending=true;
      return fetch("/api/integrations/cloudbeds/operations?view=housekeeping",{cache:"no-store"})
      .then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||"Cloudbeds housekeeping queue unavailable");
        if(!housekeepingWorkDateAllowed(j.date,state.operatingDate,j.prelaunchCalendarAdmission===true)||!Number.isFinite(Date.parse(j.asOf))||!Array.isArray(j.turnover)||!Array.isArray(j.arrivalReadiness)||!j.counts||!Number.isFinite(j.counts.turnoverItems))throw new Error("Current Housekeeping source is incomplete. Work availability is unknown.");
        if(j.sourceFreshness!=="LIVE"||j.housekeepingAvailable!==true)throw new Error("Current Housekeeping source is stale or incomplete. Work availability is unknown.");
        return j as CloudbedsWorkQueue;})
      .then(j=>{if(active){setQueue(j);setError("")}})
      .catch(e=>{if(active){setQueue(null);setError(e instanceof Error?e.message:"Cloudbeds unavailable")}})
      .finally(()=>{pending=false});
    };
    load();const timer=window.setInterval(load,60000);return()=>{active=false;window.clearInterval(timer)};
  },[state.operatingDate]);

  const cleaning=useMemo(()=>queue?.turnover.filter(x=>x.ownerFunction==="Cleaning"&&x.kind==="TURNOVER"&&!x.confirmedCheckIn&&!x.entryHold)??[],[queue]);
  const sorted=(rows:CloudbedsWorkItem[])=>[...rows].sort(compareCloudbedsWork);
  const held=sorted(cleaning.filter(x=>x.workReleased===false||x.roomOccupied===true));
  const releasedCleaning=cleaning.filter(x=>x.workReleased!==false&&x.roomOccupied!==true);
  const sameDay=sorted(cleaning.filter(x=>x.priority==="SAME_DAY_ARRIVAL"));
  const reconciliation=queue?[...queue.turnover,...queue.arrivalReadiness].filter(x=>x.kind==="RECONCILE"):[];
  const {upcoming,actionable:reconcile,nextCheckout}=partitionDepartureQueue(reconciliation,queue?.date||'');
  const submitted=sorted(releasedCleaning.filter(x=>!turnoverGovernanceIssue(queue,x)&&(work[x.id]?.status??"OPEN")==="SUBMITTED"));
  const verified=sorted(releasedCleaning.filter(x=>!turnoverGovernanceIssue(queue,x)&&(work[x.id]?.status??"OPEN")==="VERIFIED"&&(!x.roomID||!blockedUnitIDs.has(x.roomID))));
  const actionable=sorted(releasedCleaning.filter(x=>Boolean(turnoverGovernanceIssue(queue,x))||!["SUBMITTED","VERIFIED"].includes(work[x.id]?.status??"OPEN")));
  const pendingSameDay=sameDay.filter(x=>(work[x.id]?.status??"OPEN")!=="VERIFIED"||(x.roomID?blockedUnitIDs.has(x.roomID):false));
  const riskRows=cleaning.filter(item=>{const s=work[item.id]?.status??"OPEN";return (item.roomID?blockedUnitIDs.has(item.roomID):false)||s!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,s))});

  const makeGroups=(rows:CloudbedsWorkItem[])=>{
    const map=new Map<string,RoomGroup>();
    for(const item of rows){
      const key=groupKey(item);const existing=map.get(key);
      if(existing){existing.items.push(item);existing.sameDay+=item.priority==="SAME_DAY_ARRIVAL"?1:0;continue}
      map.set(key,{key,floor:item.floor??null,roomNumber:item.houseRoomNumber??null,roomName:roomName(item),items:[item],sameDay:item.priority==="SAME_DAY_ARRIVAL"?1:0});
    }
    const groups=[...map.values()];
    for(const group of groups)group.items.sort(compareCloudbedsWork);
    groups.sort((a,b)=>{
      const riskA=Math.min(...a.items.map(item=>riskOrder[workRisk(item,work[item.id]?.status??"OPEN")]));
      const riskB=Math.min(...b.items.map(item=>riskOrder[workRisk(item,work[item.id]?.status??"OPEN")]));
      if(riskA!==riskB)return riskA-riskB;
      if(Boolean(a.sameDay)!==Boolean(b.sameDay))return a.sameDay?-1:1;
      const itemOrder=compareCloudbedsWork(a.items[0],b.items[0]);if(itemOrder!==0)return itemOrder;
      return (a.roomNumber??999)-(b.roomNumber??999);
    });
    return groups;
  };

  const roomGroups=makeGroups(actionable);
  const inspectionGroups=makeGroups(submitted);
  const sourceKnown=Boolean(queue&&housekeepingWorkDateAllowed(queue.date,state.operatingDate,queue.prelaunchCalendarAdmission===true));
  const cleaningLink=useHandoverDestination('cleaning',sourceKnown&&sync.status==='SYNCED',actionable,
    item=>[sharedDate,cloudbedsRequirementSourceRef(item)],()=>setMobileStage('cleaning'),
    item=>document.getElementById('cleaning-work-'+item.id));
  visibleActions.current=itemActions;
  useTeamExperienceScreen('CLEANING',sourceKnown,Boolean(error));
  const report=(id:string,outcome:'CONFIRMED'|'UNCONFIRMED'|'FAILED')=>timing.visible(tokens.current.get(id)??null,outcome,()=>{const row=visibleActions.current[id];return Boolean(row&&!row.busy&&(outcome==='CONFIRMED'?row.notice:row.error));});
  const quantity=(value:number)=>sourceKnown?value:"N/A";
  const jumpTo=(stage:Stage)=>{setMobileStage(stage);window.setTimeout(()=>document.getElementById(stage==="cleaning"?"hk-cleaning":"hk-inspection")?.scrollIntoView({behavior:"smooth",block:"start"}),20)};
  const canonicalAction=async(item:CloudbedsWorkItem,action:"START"|"SUBMIT")=>{
    if(!isClientSecurityCurrent(renderedSecurity))return;
    const date=sharedDate,pendingKey=`${date}:${item.id}`;
    if(pendingActions.current.has(pendingKey)||unconfirmedActions.current.has(pendingKey))return;
    tokens.current.set(item.id,timing.begin());
    const security=getClientSecuritySnapshot(),current=()=>date===actionDate.current&&isClientSecurityCurrent(security),started=performance.now();let committed=false,sent=false,rejected=false,receipt:CleaningSaveReceipt|undefined;
    try{
      if(turnoverGovernanceIssue(queue,item))throw new Error("Governed Requirement linkage is incomplete. Management reconciliation is required before this action.");
      if(!sourceKnown)throw new Error("Current turnover source is unavailable. Refresh before acting.");
      if(item.workReleased===false)throw new Error(`${workTitle(item)} has not been released by confirmed Cloudbeds departure.`);
      if(item.roomID&&blockedUnitIDs.has(item.roomID))throw new Error(`${workTitle(item)} is blocked by a wrong-bed discrepancy. Front Desk must reconcile the physical assignment first.`);
      const previous=canonicalWork[item.id]??defaultCloudbedsWorkState();
      pendingActions.current.add(pendingKey);
      setItemActions(current=>({...current,[item.id]:{action,busy:true,optimistic:{...previous,status:action==="START"?"IN_PROGRESS":"SUBMITTED",rejectionReason:undefined,verifier:undefined,acceptance:undefined}}}));
      window.requestAnimationFrame?.(()=>console.info(JSON.stringify({event:"housekeeping_action_client",action,phase:"visual_pending",durationMs:Number((performance.now()-started).toFixed(1))})));
      sent=true;const response=await fetch("/api/housekeeping/work",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({date,workId:item.id,action})});
      const body=await response.json().catch(()=>null);
      if(!current())return;
      const hasState=body?.workState&&["OPEN","IN_PROGRESS","SUBMITTED","VERIFIED","REJECTED"].includes(body.workState.status)&&Array.isArray(body.workState.evidence);
      committed=Boolean(hasState&&(body?.committed===true||(response.ok&&body?.ok)));
      rejected=!response.ok&&Boolean(body)&&response.status<500&&body.committed!=='UNKNOWN'&&!committed;
      if(committed&&Number.isSafeInteger(body.workRevision)&&body.workRevision>=0)receipt={revision:body.workRevision,state:normalizeCloudbedsWorkState(body.workState)};
      if(committed){
        setServerWork(current=>({...current,[item.id]:normalizeCloudbedsWorkState(body.workState)}));
        if(Number.isFinite(body.workRevision))setServerRevisions(current=>({...current,[item.id]:body.workRevision}));
      }
      if(!response.ok||!body?.ok||!hasState||!receipt)throw new Error(body?.error||"Save confirmation unavailable. Check saved work; do not repeat the action.");
      const notice=action==="START"?"cleaning started · Requirement acknowledged and action clock started":"submitted for independent Front Desk verification · Requirement remains open until verified";
      setItemActions(current=>({...current,[item.id]:{action,busy:false,notice,committed:true}}));report(item.id,'CONFIRMED');
      addAudit("CLOUDBEDS_WORK",`Housekeeping ${action==="START"?"started":"submitted"} turnover through canonical Requirement · ${workTitle(item)}`);
      console.info(JSON.stringify({event:"housekeeping_action_client",action,phase:"confirmed",durationMs:Number((performance.now()-started).toFixed(1))}));
    }catch(err){
      const unconfirmed=sent&&!committed&&!rejected;
      if(unconfirmed&&current())unconfirmedActions.current.add(pendingKey);
      if(current()){setItemActions(rows=>({...rows,[item.id]:{action,busy:false,committed,receipt,unconfirmed,error:committed?'Cleaning state saved; Requirement confirmation remains incomplete. Check saved work without repeating this action.':unconfirmed?'Checking whether it saved. No confirmation was received; do not repeat this action.':err instanceof Error?err.message:"Housekeeping action failed."}}));report(item.id,committed||unconfirmed?'UNCONFIRMED':'FAILED');}
    }finally{pendingActions.current.delete(pendingKey)}
  };

  const checkConfirmation=async(item:CloudbedsWorkItem)=>{
    if(!isClientSecurityCurrent(renderedSecurity))return;
    const feedback=itemActions[item.id],date=sharedDate,key=`${date}:${item.id}`;
    if(!feedback||pendingActions.current.has(key))return;
    const security=getClientSecuritySnapshot(),current=()=>date===actionDate.current&&isClientSecurityCurrent(security);
    pendingActions.current.add(key);setItemActions(rows=>({...rows,[item.id]:{...feedback,busy:true,checking:true}}));
    try{
      const result=await checkCleaningSave(date,item.id,feedback.receipt);if(!current())return;
      if(result.state){setServerWork(rows=>({...rows,[item.id]:result.state!}));setServerRevisions(rows=>({...rows,[item.id]:result.revision}));}
      setItemActions(rows=>({...rows,[item.id]:{...feedback,busy:false,checking:false,unconfirmed:!feedback.committed,notice:result.receiptMatches?'Saved cleaning state confirmed from the canonical record.':undefined,error:feedback.committed?'The original cleaning state was saved. Requirement confirmation remains incomplete; no physical action was repeated.':'The current record was checked, but no receipt identifies this attempt. Its save outcome remains unconfirmed; no action was repeated.'}}));report(item.id,result.receiptMatches?'CONFIRMED':'UNCONFIRMED');
    }catch(error){if(current()){setItemActions(rows=>({...rows,[item.id]:{...feedback,busy:false,checking:false,error:error instanceof Error?error.message:'Saved work confirmation is unavailable. No action was repeated.'}}));report(item.id,'UNCONFIRMED');}}
    finally{pendingActions.current.delete(key);}
  };

  const card=(item:CloudbedsWorkItem,mode:"route"|"inspection")=>{
    const s=work[item.id]??defaultCloudbedsWorkState();
    const risk=workRisk(item,s.status);
    const arrivalText=item.priority==="SAME_DAY_ARRIVAL"?(item.etaKnown&&item.nextArrivalTime?`NEXT ARRIVAL · ${item.nextArrivalTime}`:`NEXT ARRIVAL · ETA UNKNOWN · OPERATING DEADLINE ${item.arrivalDeadline||"14:00"}`):null;
    const feedback=itemActions[item.id],busy=Boolean(feedback?.busy),actionBlocked=busy||Boolean(feedback?.unconfirmed);
    const obstruction=state.cleaningObstructions?.find(row=>row.unitId===item.roomID&&row.status==='OPEN')||state.cleaningObstructions?.filter(row=>row.unitId===item.roomID).sort((a,b)=>Date.parse(b.reportedAt)-Date.parse(a.reportedAt))[0];
    const blocked=Boolean(item.roomID&&blockedUnitIDs.has(item.roomID))||obstruction?.status==='OPEN'||locallyBlocked.has(item.roomID||item.id);
    const releaseHold=item.workReleased===false||item.roomOccupied===true;
    const linkageIssue=turnoverGovernanceIssue(queue,item);
    const statusLabel=s.status==="IN_PROGRESS"?"CLEANING":s.status.replaceAll("_"," ");
    const stateLabel=linkageIssue||queue?.physicalBlocks?.status==='UNAVAILABLE'?"READINESS UNKNOWN":item.roomOccupied?"OCCUPIED · NOT RELEASED":blocked?"BLOCKED":releaseHold?(item.releaseState==="LATE_CHECKOUT_HOLD"?"LATE CHECKOUT HOLD":"DEPARTURE CONFIRMATION"):`${statusLabel}${busy?feedback?.checking?" · CHECKING SAVED WORK":" · SAVING":feedback?.error?" · ERROR":feedback?.notice?" · SAVED":""}`;
    return <div className={`hk-work311 hk-work-${mode}311 ${item.priority==="SAME_DAY_ARRIVAL"?"priority":""} ${s.status.toLowerCase()} risk-${risk.toLowerCase().replaceAll("_","-")}`} key={item.id} id={'cleaning-work-'+item.id} tabIndex={-1} data-work-id={item.id} aria-busy={busy}>
      <div className="hk-head311"><div><b>{workTitle(item)}</b><small className="hk-location311">{workLocation(item)}</small></div><span className="hk-item-state311">{stateLabel}</span></div>
      {arrivalText&&<div className={`hk-arrival311 ${risk.toLowerCase().replaceAll("_","-")}`}><b>{arrivalText}</b><span>{riskLabel(risk)}</span></div>}
      <p className="hk-outcome311">{item.outcome}</p>
      {linkageIssue&&<p className="hk-rejection311" role="status">{turnoverGovernanceReason(linkageIssue)}</p>}
      <div className="hk-meta311"><span>{item.dueAt}</span>{item.departureReleaseTime&&<span>APPROVED RELEASE · {item.departureReleaseTime}</span>}{item.lateCheckoutApprovedBy&&<span>APPROVED BY · {item.lateCheckoutApprovedBy}</span>}<span>{item.housekeepingCondition?`PMS · ${item.housekeepingCondition.toUpperCase()}`:"PMS LIVE"}</span><span>{item.mappingConfidence?.replaceAll("_"," ")||"MAPPED"}</span>{item.nextGuest&&<span>Next · {item.nextGuest}</span>}{s.updatedBy&&<span>UPDATED · {s.updatedBy}</span>}</div>
      {releaseHold&&item.roomOccupied&&<p className="hk-rejection311">Cloudbeds reports this unit as occupied. Front Desk must reconcile physical release before turnover work.</p>}
      {releaseHold&&!item.roomOccupied&&<p className="hk-rejection311"><strong>{item.releaseState==="LATE_CHECKOUT_HOLD"?"Not released to Cleaning:":"Front Desk confirmation required:"}</strong> {item.releaseState==="LATE_CHECKOUT_HOLD"?`House OS honors the approved late checkout through ${item.departureReleaseTime||"the approved time"}; the usable turnover window is already reflected in arrival risk.`:`The approved time ${item.departureReleaseTime||""} has passed but Cloudbeds still shows the guest checked in. Cleaning remains locked until departure is reconciled.`}</p>}
      {!releaseHold&&blocked&&!obstruction&&<p className="hk-rejection311"><strong>Front Desk control:</strong> {queue?.physicalBlocks?.status==='UNAVAILABLE'?'Current physical controls are unavailable; no release is established.':'A standing physical hold must be reconciled before turnover work or READY release.'}</p>}
      {state.cleaningObstructions&&<CleaningObstructionControl workId={item.id} date={sharedDate} issue={obstruction} enabled={!busy&&!linkageIssue&&['OPEN','IN_PROGRESS','REJECTED'].includes(s.status)} draft={obstructionDrafts[item.id]||{reason:'GUEST_BELONGINGS',note:''}} onDraft={draft=>setObstructionDrafts(current=>{const next={...current};if(draft.reason==='GUEST_BELONGINGS'&&!draft.note)delete next[item.id];else next[item.id]=draft;return next;})} onBlocked={()=>setLocallyBlocked(current=>new Set([...current,item.roomID||item.id]))}/>}
      {!releaseHold&&!blocked&&s.rejectionReason&&<p className="hk-rejection311"><strong>Returned:</strong> {s.rejectionReason}</p>}
      {feedback?.checking&&<p className="policy" role="status">Checking saved work… No physical action is being repeated.</p>}
      {feedback?.error&&<p className="hk-rejection311" role="alert"><strong>{workTitle(item)} · {feedback.action==="START"?"Start":"Submit"} {feedback.committed?"confirmation incomplete":feedback.unconfirmed?"save unconfirmed":"failed"}:</strong> {feedback.error}</p>}
      {feedback?.notice&&<p className="policy" role="status">{workTitle(item)} · {feedback.notice}</p>}
      <div className="hk-actions311">
        {releaseHold?<span className="btn hk-awaiting311">{item.releaseState==="LATE_CHECKOUT_HOLD"?"Waiting for confirmed departure":"Front Desk departure reconciliation required"}</span>:linkageIssue?<span className="btn hk-awaiting311">Governed Requirement reconciliation required</span>:blocked?<span className="btn hk-awaiting311">Front Desk reconciliation required</span>:<>
          {["OPEN","REJECTED"].includes(s.status)&&<button type="button" className="btn primary" disabled={actionBlocked} onClick={()=>void canonicalAction(item,"START")}>Start</button>}
          {s.status==="IN_PROGRESS"&&<button type="button" className="btn primary" disabled={actionBlocked} onClick={()=>void canonicalAction(item,"SUBMIT")}>{busy&&!feedback?.checking?(feedback?.action==="START"?"Starting…":"Submitting…"):"Submit for verification"}</button>}
          {s.status==="SUBMITTED"&&<span className="btn hk-awaiting311">Waiting for Front Desk verification</span>}
          {s.status==="VERIFIED"&&<span className="btn hk-ready-btn311">✓ Verified ready</span>}
        </>}
        {(feedback?.committed||feedback?.unconfirmed)&&feedback.error&&<button type="button" className="btn" disabled={busy} onClick={()=>void checkConfirmation(item)}>Check saved work</button>}
      </div>
    </div>;
  };

  const group=(room:RoomGroup,index:number,mode:"route"|"inspection")=>{
    const highestRisk=Math.min(...room.items.map(item=>riskOrder[workRisk(item,work[item.id]?.status??"OPEN")]));
    const riskName=(Object.keys(riskOrder) as Array<keyof typeof riskOrder>).find(key=>riskOrder[key]===highestRisk)||"ON_TRACK";
    const floor=room.floor?`Floor ${room.floor}`:"Floor —";const number=room.roomNumber?`Room ${String(room.roomNumber).padStart(2,"0")}`:"Room —";
    const hasInProgress=room.items.some(item=>(work[item.id]?.status??"OPEN")==="IN_PROGRESS");
    const hasRejected=room.items.some(item=>(work[item.id]?.status??"OPEN")==="REJECTED");
    const hasBlocked=room.items.some(item=>Boolean(item.roomID&&blockedUnitIDs.has(item.roomID)));
    const stageLabel=hasBlocked?"FRONT DESK BLOCK":mode==="inspection"?"VERIFICATION DUE":hasInProgress?"IN CLEANING":hasRejected?"RETURNED":"CLEAN NOW";
    const deadlineItem=room.items.find(item=>item.priority==="SAME_DAY_ARRIVAL");
    const deadline=deadlineItem?(deadlineItem.etaKnown&&deadlineItem.nextArrivalTime?deadlineItem.nextArrivalTime:deadlineItem.arrivalDeadline||"14:00"):null;
    return <div className={`hk-room-group311 ${mode} risk-level-${highestRisk}`} key={room.key}>
      <div className="hk-room-group-head311">
        {mode==="route"&&<div className="hk-route-number311">{String(index+1).padStart(2,"0")}</div>}
        <div className="hk-room-title311"><div className="eyebrow">{mode==="route"?"Cleaning route":"Front Desk verification queue"} · {floor}</div><h3>{number} · {room.roomName}</h3><p>{room.items.length} turnover {room.items.length===1?"unit":"units"}{room.sameDay?` · ${room.sameDay} same-day`:""}{mode==="route"?" · finish the due work here before moving on":" · Cleaning has submitted the outcome; Front Desk owns release"}</p></div>
        <div className="hk-room-state311"><strong>{stageLabel}</strong><span className={`status ${highestRisk<=1?"bad":highestRisk===2?"attention":"ok"}`}>{riskName.replaceAll("_"," ")}</span></div>
      </div>
      {deadline&&<div className={`hk-deadline-ribbon311 risk-${riskName.toLowerCase().replaceAll("_","-")}`}><span>EARLIEST ARRIVAL DEADLINE</span><b>{deadline}</b><em>{riskLabel(riskName)}</em></div>}
      <div className="hk-room-items311">{room.items.map(item=>card(item,mode))}</div>
    </div>;
  };

 return <div className={`page housekeeping311 ${view.page}`}>
  <div className="pagehead"><div><div className="eyebrow">Room turnover</div><h1>Housekeeping</h1></div><div className="right">Updates every 60s<br/>{queue?`PMS refreshed ${new Date(queue.asOf).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}`:"Connecting to Cloudbeds"} · {sync.status}</div></div>
  {error&&<section className="card"><div className="cardhead"><h3>Housekeeping source unavailable</h3><span>SOURCE UNAVAILABLE</span></div><p className="policy">{error} Current turnover demand and verification counts are unknown.</p></section>}
  {cleaningLink&&<p role="status" className="policy">{cleaningLink}</p>}
  <TurnoverGovernanceNotice queue={queue} current={sourceKnown}/>
  <div className={`${review.summary} ${view.stages}`} aria-label="Housekeeping workflow stages">
    <div><button type="button" onClick={()=>jumpTo("cleaning")}><b>{quantity(actionable.length)}</b><span>Cleaning route →</span></button></div>
    <div><button type="button" onClick={()=>jumpTo("inspection")}><b>{quantity(submitted.length)}</b><span>Awaiting inspection →</span></button></div>
    <div><b>{quantity(verified.length)}</b><span>Verified ready</span></div>
    <div><b>{quantity(held.length)}</b><span>Release holds</span></div>
    <div><b>{quantity(riskRows.length)}</b><span>At risk</span></div>
  </div>
  <div className={view.actions}>
   <strong>{sourceKnown?`${roomGroups.length} rooms on route · ${pendingSameDay.length} same-day priorities`:"Source unavailable · work counts unknown"}</strong>
   {held.length>0&&<a href="#hk-held">Do not enter · {held.length} on hold ↓</a>}
   {reconcile.length>0&&<a href="#hk-reconcile">Reconciliation · {reconcile.length} ↓</a>}
  </div>
  <div className="hk-workbench311">
  <section id="hk-cleaning" className={`card hk-route311 hk-stage-panel311 ${mobileStage==="cleaning"?"mobile-active":""}`}><div className="hk-zone-head311 cleaning"><div><span>01</span><div><div className="eyebrow">Released work</div><h3>Cleaning route</h3></div></div><b>{sourceKnown?`${roomGroups.length} rooms · urgent first`:"N/A · current route unavailable"}</b></div>{sourceKnown&&roomGroups.length?roomGroups.map((room,index)=>group(room,index,"route")):<div className="hk-empty311">{!sourceKnown?"Current turnover demand has not loaded; work availability is unknown.":releasedCleaning.length?`No cleaning actions remain on this route. ${submitted.length} turnover unit(s) await Front Desk verification; ${verified.length} are verified ready. `:`No released turnover work in the ${queue!.date} source snapshot. Source ${queue!.sourceFreshness||"freshness unconfirmed"}, observed ${new Date(queue!.asOf).toLocaleString("en-US",{timeZone:"America/Mexico_City"})}. Check release holds and Stayover + bathrooms separately.`}</div>}</section>
  <section id="hk-inspection" className={`card hk-inspection311 hk-stage-panel311 ${mobileStage==="inspection"?"mobile-active":""}`}><div className="hk-zone-head311 inspection"><div><span>02</span><div><div className="eyebrow">Physical inspection</div><h3>Front Desk verification due</h3></div></div><b>Reception, General Manager or Owner checks each bed</b></div>{sourceKnown&&inspectionGroups.length?inspectionGroups.map((room,index)=>group(room,index,"inspection")):<div className="hk-empty311">{sourceKnown?"Nothing is waiting for Front Desk verification.":"Current verification demand is unknown until the Housekeeping source is available."}</div>}
  </section>
  </div>
  {held.length>0&&<section id="hk-held" className="card" style={{marginTop:10}}><div className="cardhead"><h3>Turnovers planned · not released to Cleaning</h3><span>{held.length} HOLD{held.length===1?"":"S"}</span></div><p className="policy">Do not enter. Wait for Cloudbeds to confirm departure and the bed to appear on the cleaning route.</p><div className="hk-room-items311">{held.map(item=>card(item,"route"))}</div></section>}
  {reconcile.length>0&&<section id="hk-reconcile" className="card" style={{marginTop:10}}><div className="cardhead"><h3>Front Desk reconciliation required</h3><span>{reconcile.length} unresolved departure / mapping / assignment item{reconcile.length===1?"":"s"}</span></div><p className="policy">House OS could not safely release these records. A passed late-checkout time with the guest still checked in is a Front Desk departure-confirmation issue, not permission for Cleaning to assume the bed is vacant.</p>{reconcile.map(x=>{const presentation=departureQueuePresentation(x,queue!.date);return <div className="row" key={x.id}><div><b>{x.roomName||x.guestName} · reservation {x.reservationID}</b><p>{presentation.outcome}</p></div><span>{presentation.dueAt}</span></div>})}</section>}
  {verified.length>0&&<details className={view.reference}><summary>Verified ready today · {verified.length}</summary>{verified.map(item=><div className="hk-ready-row311" key={item.id}><div><strong>✓</strong><div><b>{workTitle(item)}</b><span>{workLocation(item)}</span></div></div><em>READY</em></div>)}</details>}
  {upcoming.length>0&&<details className="card" style={{marginTop:10}}><summary>{upcoming.length} upcoming departure{upcoming.length===1?"":"s"} · earliest scheduled checkout {nextCheckout}</summary><p className="policy">Still checked in. These departures are not overdue; Cleaning remains protected until Cloudbeds confirms checkout.</p>{upcoming.map(x=>{const view=departureQueuePresentation(x,queue!.date);return <div className="row" key={x.id}><b>{x.roomName||x.guestName} · reservation {x.reservationID}</b><span>{view.dueAt}</span></div>})}</details>}
  <details className={view.reference}><summary>Turnover totals and release rules</summary>
   <div className="hk-kpis311"><div className="hk-kpi311"><span>Turnovers</span><b>{quantity(cleaning.length)}</b></div><div className="hk-kpi311"><span>Release holds</span><b>{quantity(held.length)}</b></div><div className="hk-kpi311"><span>Rooms on route</span><b>{quantity(roomGroups.length)}</b></div><div className="hk-kpi311"><span>Same-day priority</span><b>{quantity(pendingSameDay.length)}</b></div><div className="hk-kpi311"><span>At risk ≤90m</span><b>{quantity(riskRows.length)}</b></div><div className="hk-kpi311"><span>Verification due</span><b>{quantity(submitted.length)}</b></div><div className="hk-kpi311"><span>Verified ready</span><b>{quantity(verified.length)}</b></div></div>
   <section className="card hk-priority-rule311"><div className="cardhead"><h3>Room-first route</h3><span>{sync.status} · revision {sync.revision}</span></div><p className="policy"><strong>Finish the due work in each room before moving on.</strong> Arrival risk uses the approved thresholds: ATTENTION at 3 hours, AT RISK at 90 minutes, CRITICAL at 30 minutes. An approved late checkout compresses the usable turnover window from the approved release time to the next arrival, but it never releases Cleaning early. Cloudbeds departure confirmation remains the physical release trigger.</p></section>
   <section className="card" style={{marginTop:10}}><div className="cardhead"><h3>Housekeeping rule</h3><span>Release and inspection</span></div><p className="policy"><strong>Cleaning submitted does not mean ready, and an approved checkout time does not mean departed.</strong> Cloudbeds confirms physical release from the stay. House OS can plan and reprioritize around an approved late checkout, but Cleaning cannot start until that release is confirmed. After Cleaning submits an individual bed, Reception, General Manager or Owner performs final VERIFIED READY verification.</p></section>
  </details>
 </div>;
}
