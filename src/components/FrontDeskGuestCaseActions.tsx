'use client';
import {useEffect,useId,useState,type FormEvent} from 'react';
import {useStaffDraft} from '@/lib/use-staff-draft';
import GuestCaseHandoffStatus from './GuestCaseHandoffStatus';
import Link from 'next/link';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {deskCaseActions,deskCaseNoteMinimum,deskActionLabels,frontDeskResolution,guestCaseLink,guestCaseProperty,type DeskAction,type DeskActionType} from '@/domain/front-desk-guest-resolution';
import {routineLateCheckout} from '@/domain/late-checkout-workflow';
import type {GuestCase} from '@/domain/types';
import type {useFrontDeskGuestResolution} from '@/lib/use-front-desk-guest-resolution';
import styles from './FrontDeskExceptionControls311.module.css';

type Props={row:GuestCase;resolution:ReturnType<typeof useFrontDeskGuestResolution>};

function caseActionLabel(row:GuestCase,type:DeskActionType){
 if(row.status==='WAITING_OPS'){
  if(type==='CLOSE_GUEST_CASE')return 'Close without follow-up';
  if(type==='ROUTE_OPERATIONAL_CAUSE')return 'Assign operational recipient';
 }
 return deskActionLabels[type];
}

function ActionForm({row,type,resolution,cancel}:Props&{type:DeskActionType;cancel:()=>void}){
 const draft=useStaffDraft('case-action:'+resolution.scope+':'+row.id+':'+type);
 const [firstVersion]=useState(row.lifecycleVersion??0);
 const openedVersion=Number(draft.fields.version??firstVersion);
 const note=draft.fields.note??'',choice=draft.fields.choice??'',deadline=draft.fields.deadline??'';
 const change=(field:string,value:string)=>draft.update({[field]:value,version:String(openedVersion)});
 const [recipients,setRecipients]=useState<Array<{id:string;name:string;primaryFunction:string}>|null>(null),[recipientError,setRecipientError]=useState('');
 const routing=type==='ROUTE_OPERATIONAL_CAUSE';
 useEffect(()=>{
  if(!routing)return;let active=true;const controller=new AbortController();
  void fetch('/api/guest-care/handoff',{cache:'no-store',signal:controller.signal}).then(async response=>{const body=await response.json();if(!response.ok||!body.ok||!Array.isArray(body.people))throw Error();if(active)setRecipients(body.people);}).catch(()=>{if(active)setRecipientError('Recipient access could not be established. Keep the case open.');});
  return()=>{active=false;controller.abort();};
 },[routing,resolution.scope]);
 const helpId=useId();
 const warning=type==='RECORD_VERBAL_WARNING';
 const minimum=deskCaseNoteMinimum(type);
 const noteMissing=note.trim().length<minimum;
 const changed=openedVersion!==(row.lifecycleVersion??0);
 const isFollowUp=type==='COMPLETE_FOLLOW_UP',late=isFollowUp&&routineLateCheckout(row);
 const needsChoice=routing||type==='CLOSE_GUEST_CASE'||type==='CLASSIFY'||(isFollowUp&&!late);
 const restoration=type==='MARK_OPERATIONAL_RESTORED';
 const [attempted,setAttempted]=useState(false);
 const needsDeadline=restoration||(isFollowUp&&choice==='NOT_RECOVERED');
 const invalidDeadline=needsDeadline&&!Number.isFinite(Date.parse(deadline+'-06:00'));
 const needsNote=type!=='START_CARE';
 const pending=resolution.paused||resolution.locked(row.id);
 const disabled=pending||changed||!deskCaseActions(row,resolution.profile).includes(type);
 const phase=resolution.feedback.find(entry=>entry.id===row.id&&entry.action===type)?.phase;
 const saveLabel=phase==='saving'?(warning?'Saving warning…':routing?'Sending handoff…':'Saving action…'):phase==='checking'?(warning?'Checking warning…':'Checking saved action…'):phase==='unconfirmed'?'Awaiting confirmation':routing?'Send operational handoff':type==='CLOSE_GUEST_CASE'||type==='RESOLVE_CONDUCT'?'Save closure':restoration?'Save restoration':'Save action';
 const submit=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();
  if(disabled)return;
  if(restoration&&(noteMissing||invalidDeadline)){
   setAttempted(true);
   e.currentTarget.querySelector<HTMLElement>(noteMissing?'textarea':'input[type="datetime-local"]')?.focus();
   return;
  }
  if((needsNote&&noteMissing)||(needsChoice&&!choice)||invalidDeadline)return;
  const detail=note.trim();
  const due=needsDeadline?new Date(deadline+'-06:00').toISOString():undefined;
  let request:DeskAction;
  switch(type){
   case 'CLOSE_GUEST_CASE':if(choice!=='HANDLED_AT_DESK'&&choice!=='GUEST_CONFIRMED_RECOVERY')return;request={type,outcome:choice,note:detail};break;
   case 'CLASSIFY':{const level=Number(choice);if(level!==1&&level!==2&&level!==3&&level!==4)return;request={type,level,reason:detail};break;}
   case 'MARK_OPERATIONAL_RESTORED':if(!due)return;request={type,followUpDue:due,note:detail};break;
   case 'COMPLETE_FOLLOW_UP':if(!late&&choice!=='RECOVERED'&&choice!=='NOT_RECOVERED')return;request=choice==='NOT_RECOVERED'?{type,outcome:'NOT_RECOVERED',note:detail,nextFollowUpDue:due}:{type,outcome:'RECOVERED',note:detail};break;
   case 'ROUTE_OPERATIONAL_CAUSE':if(!recipients?.some(p=>p.id===choice))return;request={type,recipientPersonId:choice,instruction:detail};break;
   case 'START_CARE':request={type};break;
   default:request={type,note:detail};
  }
  if(await resolution.apply(row,request,draft.operationId())){draft.clear();cancel();}
 };
 return <form className={styles.caseForm} onSubmit={submit} noValidate={restoration}>
  <strong>{caseActionLabel(row,type)}</strong>
  {draft.error&&<p role="status">{draft.error}</p>}
  {changed&&<p role="alert">This case changed. Cancel and review the current case before saving.</p>}
  {needsChoice&&<label>{routing?'Send operational work to':type==='CLASSIFY'?'Policy level':'Actual outcome'}<select required value={choice} onChange={e=>change('choice',e.target.value)} disabled={disabled||routing&&!recipients}>
   <option value="">Choose…</option>
   {routing?recipients?.map(person=><option key={person.id} value={person.id}>{person.name} · {person.primaryFunction}</option>):type==='CLOSE_GUEST_CASE'?<><option value="HANDLED_AT_DESK">Handled at Front Desk</option><option value="GUEST_CONFIRMED_RECOVERY">Guest confirmed recovery</option></>:type==='CLASSIFY'?[1,2,3,4].map(level=><option key={level} value={level}>Level {level}</option>):<><option value="RECOVERED">Guest confirmed recovery</option><option value="NOT_RECOVERED">Still needs follow-up</option></>}
  </select></label>}
  {routing&&<p className="policy">Describe only the operational work this person needs. Reception keeps guest follow-up. Sending is not acceptance, restoration or case closure.</p>}
  {recipientError&&<p role="alert">{recipientError}</p>}
  {needsNote&&<label>{routing?'Operational work required':type==='CLASSIFY'?'Classification reason':type==='MARK_OPERATIONAL_RESTORED'?'What confirms the issue was fixed?':type==='RECORD_VERBAL_WARNING'||type==='RECORD_FINAL_WARNING'?'Warning given and guest response':type==='CLOSE_GUEST_CASE'||type==='RESOLVE_CONDUCT'?'Closure note':'Outcome note'}<textarea required minLength={minimum} maxLength={routing?2000:undefined} rows={2} value={note} onChange={e=>change('note',e.target.value)} disabled={disabled} aria-invalid={restoration&&attempted&&noteMissing||undefined} aria-describedby={noteMissing&&(warning||restoration&&attempted)?helpId:undefined}/></label>}
  {warning&&noteMissing&&<small id={helpId}>Record what was said and the guest’s response.</small>}
  {restoration&&attempted&&noteMissing&&<small role="alert" id={helpId}>Describe the fix in at least {minimum} characters.</small>}
  {needsDeadline&&<label>Next follow-up (Mexico City time){restoration?' · Required':''}<input type="datetime-local" value={deadline} onChange={e=>change('deadline',e.target.value)} required disabled={disabled} aria-invalid={restoration&&attempted&&invalidDeadline||undefined} aria-describedby={restoration&&attempted&&invalidDeadline?helpId+'-deadline':undefined}/></label>}
  {restoration&&attempted&&invalidDeadline&&<small id={helpId+'-deadline'} role="alert">Choose a follow-up date and time to save the restoration.</small>}
  {restoration&&<small>After saving, use Record guest outcome to close the case when the guest confirms the fix.</small>}
  <div className="buttonrow"><button type="submit" className="btn primary" disabled={disabled||(!restoration&&((needsChoice&&!choice)||(needsNote&&noteMissing)||invalidDeadline))}>{saveLabel}</button><button type="button" className="btn" onClick={()=>{draft.clear();cancel();}} disabled={pending}>Cancel</button></div>
 </form>;
}
export default function FrontDeskGuestCaseActions({row,resolution}:Props){
 const [selected,setSelected]=useState<DeskActionType|null>(null);
 const actions=deskCaseActions(row,resolution.profile);
 const decision=frontDeskResolution(row,resolution.profile);
 const guided=actions.some(action=>action.startsWith('RECORD_')||action==='CLASSIFY');
 const explain=!decision.action&&(!actions.length||guided);
 const warningFeedback=resolution.feedback.find(entry=>entry.id===row.id&&entry.action==='RECORD_VERBAL_WARNING');
 const routeFeedback=resolution.feedback.find(entry=>entry.id===row.id&&entry.action==='ROUTE_OPERATIONAL_CAUSE');
 const profile=resolution.profile;
 const keepWarningDraft=selected==='RECORD_VERBAL_WARNING'&&profile&&hasPropertyAccess(profile,guestCaseProperty)&&hasPermission(profile,'GUEST_CONDUCT_LEVEL1_ACTION')&&(hasPermission(profile,'GUEST_CASE_VIEW')||hasPermission(profile,'GUEST_VIEW'));
 return <div className={styles.caseActions}>
  <GuestCaseHandoffStatus row={row} scope={resolution.scope} paused={resolution.paused} busy={resolution.locked(row.id)} onFinish={resolution.canFinishHandoff?.(row)?()=>void resolution.finishHandoff(row):undefined}/>
  {explain&&<p>{decision.reason}</p>}
  {selected&&(actions.includes(selected)||keepWarningDraft)?<ActionForm key={resolution.scope+selected} row={row} type={selected} resolution={resolution} cancel={()=>setSelected(null)}/>:<div className="buttonrow">{actions.map(type=><button type="button" key={type} className="btn" disabled={resolution.paused||resolution.locked(row.id)} onClick={()=>setSelected(type)}>{caseActionLabel(row,type)}</button>)}</div>}
  {warningFeedback&&<div role={['error','unconfirmed'].includes(warningFeedback.phase)?'alert':'status'}>{warningFeedback.message}
   {warningFeedback.phase==='unconfirmed'&&<button type="button" className="btn" disabled={resolution.paused} onClick={async()=>{if(await resolution.checkSaved(row.id))setSelected(null);}}>Check saved warning</button>}
  </div>}
  {!row.operationalHandoff&&routeFeedback?.phase==='unconfirmed'&&<div role="alert">{routeFeedback.message}<button type="button" className="btn" disabled={resolution.paused} onClick={()=>void resolution.finishHandoff(row)}>Check and finish original handoff</button></div>}
  {explain&&<Link href={guestCaseLink(row.id)} prefetch={false}>Review case</Link>}
 </div>;
}
