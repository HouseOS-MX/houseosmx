'use client';
import {useState,type FormEvent} from 'react';
import {deskCaseActions,deskActionLabels,frontDeskResolution,guestCaseLink,type DeskAction,type DeskActionType} from '@/domain/front-desk-guest-resolution';
import {routineLateCheckout} from '@/domain/late-checkout-workflow';
import type {GuestCase} from '@/domain/types';
import type {useFrontDeskGuestResolution} from '@/lib/use-front-desk-guest-resolution';
import styles from './FrontDeskExceptionControls311.module.css';

type Props={row:GuestCase;resolution:ReturnType<typeof useFrontDeskGuestResolution>};

function ActionForm({row,type,resolution,cancel}:Props&{type:DeskActionType;cancel:()=>void}){
 const [note,setNote]=useState(''),[choice,setChoice]=useState(''),[deadline,setDeadline]=useState('');
 const [openedVersion]=useState(row.lifecycleVersion??0);
 const changed=openedVersion!==(row.lifecycleVersion??0);
 const isFollowUp=type==='COMPLETE_FOLLOW_UP',late=isFollowUp&&routineLateCheckout(row);
 const needsChoice=type==='CLOSE_GUEST_CASE'||type==='CLASSIFY'||(isFollowUp&&!late);
 const needsDeadline=type==='MARK_OPERATIONAL_RESTORED'||(isFollowUp&&choice==='NOT_RECOVERED');
 const needsNote=type!=='START_CARE'&&type!=='ROUTE_OPERATIONAL_CAUSE';
 const pending=resolution.paused||resolution.locked(row.id);
 const disabled=pending||changed;
 const submit=async(e:FormEvent)=>{
  e.preventDefault();
  if(disabled||(needsNote&&note.trim().length<5)||(needsChoice&&!choice)||(needsDeadline&&!deadline))return;
  const detail=note.trim();
  const due=needsDeadline?new Date(deadline+'-06:00').toISOString():undefined;
  let request:DeskAction;
  switch(type){
   case 'CLOSE_GUEST_CASE':if(choice!=='HANDLED_AT_DESK'&&choice!=='GUEST_CONFIRMED_RECOVERY')return;request={type,outcome:choice,note:detail};break;
   case 'CLASSIFY':{const level=Number(choice);if(level!==1&&level!==2&&level!==3&&level!==4)return;request={type,level,reason:detail};break;}
   case 'MARK_OPERATIONAL_RESTORED':if(!due)return;request={type,followUpDue:due,note:detail};break;
   case 'COMPLETE_FOLLOW_UP':if(!late&&choice!=='RECOVERED'&&choice!=='NOT_RECOVERED')return;request=choice==='NOT_RECOVERED'?{type,outcome:'NOT_RECOVERED',note:detail,nextFollowUpDue:due}:{type,outcome:'RECOVERED',note:detail};break;
   case 'START_CARE':case 'ROUTE_OPERATIONAL_CAUSE':request={type};break;
   default:request={type,note:detail};
  }
  if(await resolution.apply(row,request))cancel();
 };
 return <form className={styles.caseForm} onSubmit={submit}>
  <strong>{deskActionLabels[type]}</strong>
  {changed&&<p role="alert">This case changed. Cancel and review the current case before saving.</p>}
  {needsChoice&&<label>{type==='CLASSIFY'?'Policy level':'Actual outcome'}<select required value={choice} onChange={e=>setChoice(e.target.value)} disabled={disabled}>
   <option value="">Choose…</option>
   {type==='CLOSE_GUEST_CASE'?<><option value="HANDLED_AT_DESK">Handled at Front Desk</option><option value="GUEST_CONFIRMED_RECOVERY">Guest confirmed recovery</option></>:type==='CLASSIFY'?[1,2,3,4].map(level=><option key={level} value={level}>Level {level}</option>):<><option value="RECOVERED">Guest confirmed recovery</option><option value="NOT_RECOVERED">Still needs follow-up</option></>}
  </select></label>}
  {needsNote&&<label>{type==='CLASSIFY'?'Classification reason':type==='MARK_OPERATIONAL_RESTORED'?'What confirms the issue was fixed?':type==='RECORD_VERBAL_WARNING'||type==='RECORD_FINAL_WARNING'?'Warning given and guest response':type==='CLOSE_GUEST_CASE'||type==='RESOLVE_CONDUCT'?'Closure note':'Outcome note'}<textarea required minLength={5} rows={2} value={note} onChange={e=>setNote(e.target.value)} disabled={disabled}/></label>}
  {needsDeadline&&<label>Next follow-up (Mexico City time)<input type="datetime-local" value={deadline} onChange={e=>setDeadline(e.target.value)} required disabled={disabled}/></label>}
  <div className="buttonrow"><button type="submit" className="btn primary" disabled={disabled||(needsChoice&&!choice)||(needsNote&&note.trim().length<5)||(needsDeadline&&!deadline)}>Save {type==='CLOSE_GUEST_CASE'||type==='RESOLVE_CONDUCT'?'closure':'action'}</button><button type="button" className="btn" onClick={cancel} disabled={pending}>Cancel</button></div>
 </form>;
}
export default function FrontDeskGuestCaseActions({row,resolution}:Props){
 const [selected,setSelected]=useState<DeskActionType|null>(null);
 const actions=deskCaseActions(row,resolution.profile);
 const decision=frontDeskResolution(row,resolution.profile);
 const guided=actions.some(action=>action.startsWith('RECORD_')||action==='CLASSIFY');
 const explain=!decision.action&&(!actions.length||guided);
 return <div className={styles.caseActions}>
  {explain&&<p>{decision.reason}</p>}
  {selected&&actions.includes(selected)?<ActionForm key={selected} row={row} type={selected} resolution={resolution} cancel={()=>setSelected(null)}/>:<div className="buttonrow">{actions.map(type=><button type="button" key={type} className="btn" disabled={resolution.paused||resolution.locked(row.id)} onClick={()=>setSelected(type)}>{deskActionLabels[type]}</button>)}</div>}
  {explain&&<a href={guestCaseLink(row.id)}>Review case</a>}
 </div>;
}
