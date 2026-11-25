'use client';
import Link from 'next/link';
import {useAccessSession} from './AccessGate';
import {useHandoverRead} from '@/lib/use-handover-read';
import {existingHandoverAccess,handoverHref,isHandoverSummary,type HandoverContext,type HandoverSummary} from '@/domain/handover-context';
import styles from './ContextualHandover.module.css';

const titles={house:'House handover','front-desk':'Front Desk handover',personal:'Your handover'};
export function HandoverContextCard({context,data,error,onRefresh}:{context:HandoverContext;data:HandoverSummary|null;error?:string;onRefresh:()=>void}){
 const count=(value:number|null|undefined)=>value===null||value===undefined?'—':value;
 return <section className={`card ${styles.card}`} aria-label={titles[context]}>
  <div className="cardhead"><h3>{titles[context]}</h3><span>{context==='house'?'HOUSE-WIDE CONTINUITY':context==='front-desk'?'FRONT DESK + NIGHT':'ASSIGNED TO YOU + INCOMING'}</span></div>
  <div className={styles.facts}>{context==='personal'?<><div><b>{count(data?.incoming)}</b><span>incoming to you</span></div><div><b>{count(data?.owned)}</b><span>you still own</span></div><div><b>{count(data?.outgoing)}</b><span>awaiting receiver acceptance</span></div></>:<><div><b>{count(data?.current)}</b><span>current Requirements in this view</span></div><div><b>{count(data?.pending)}</b><span>transfers awaiting acceptance</span></div><div><b>{count(data?.incoming)}</b><span>incoming to you</span></div></>}</div>
  {Boolean(data?.incoming)&&<p className={styles.incoming}>{data!.incoming} handover{data!.incoming===1?'':'s'} awaiting your acceptance.</p>}
  <p className="policy">The outgoing owner stays accountable until the receiver explicitly accepts. The same Requirement keeps its history and deadlines.</p>
  {data&&<p className="policy" role="status">{data.readiness==='INCOMPLETE'?'Partial coverage · ':''}{data.coverage}</p>}
  {!data&&<p className="policy" role="status">{error||'Reading saved handover coverage. Unknown is not zero.'}</p>}
  <div className="actions"><Link className="btn" href={handoverHref(context)}>{context==='personal'?'Review your handover':context==='front-desk'?'Open Front Desk continuity':'Open house handover'} →</Link><button className="btn" type="button" onClick={onRefresh}>Refresh saved view</button></div>
 </section>;
}

const validSummary=(body:unknown):body is {ok:true;summary:HandoverSummary}=>Boolean(body&&typeof body==='object'&&'ok' in body&&body.ok===true&&'summary' in body&&isHandoverSummary(body.summary));
/** Front Desk accounts without full queue authority see only their personal continuity. */
export default function ContextualHandover({context}:{context:HandoverContext}){
 const {profile}=useAccessSession(),selected=context==='front-desk'&&!existingHandoverAccess(profile)?'personal':context;
 const {allowed,data,error,refresh}=useHandoverRead(selected,true,validSummary);
 if(!allowed)return null;
 return <HandoverContextCard context={selected} data={data?.summary.context===selected?data.summary:null} error={error} onRefresh={refresh}/>;
}
