import type {GuestCase} from '@/domain/types';
import type {NoShowCurrentContext} from '@/domain/no-show-current';
import {guestCaseEvidenceLabel} from '@/domain/no-show-presentation';
import {partitionGuestCare} from '@/domain/room-move-presentation';
import {useState} from 'react';
import NoShowSourceContext from './NoShowSourceContext';
import styles from './RoomMoveDisclosure.module.css';

function CaseRow({row,context}:{row:GuestCase;context?:NoShowCurrentContext}){
 return <div className={`fd-guest-row311 severity-${row.severity}`} data-guest-case={row.id}><div><NoShowSourceContext row={row} context={context}/><b>{row.guest} · {guestCaseEvidenceLabel(row)}</b><p>{row.detail}</p><small>{row.location?`${row.location} · `:''}{row.status.replaceAll('_',' ')} · guest owner {row.guestOwner} · ops {row.opsOwner}{row.followUpStatus==='DUE'?` · FOLLOW-UP ${row.followUpDue||'DUE'}`:''}</small></div><span>{row.severity.toUpperCase()}</span></div>;
}

export function GuestCareSummaryRows({rows,context}:{rows:GuestCase[];context?:NoShowCurrentContext}){
 const {history:routine,actionable:individual}=partitionGuestCare(rows);
 const [historyOpen,setHistoryOpen]=useState(false);
 return <div className="fd-guest-list311">
  {individual.map(row=><CaseRow key={row.id} row={row} context={context}/>)}
  {routine.length>0&&<details className={styles.group} data-routine-room-moves onToggle={event=>setHistoryOpen(event.currentTarget.open)}><summary>{routine.length} routine room-move {routine.length===1?'record':'records'} <span>· history and beds</span></summary>{historyOpen&&<><p className={styles.qualification}>Recorded move history, not guest follow-ups or a count of beds awaiting inspection. Cleaning and physical readiness remain separate.</p>{routine.map(row=><CaseRow key={row.id} row={row} context={context}/>)}</>}</details>}
  {!rows.length&&<p className="fd-empty311">No open guest-care case is currently recorded.</p>}
 </div>;
}
