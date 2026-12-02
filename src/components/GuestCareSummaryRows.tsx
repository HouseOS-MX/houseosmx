import type {GuestCase} from '@/domain/types';
import type {NoShowCurrentContext} from '@/domain/no-show-current';
import {guestCaseEvidenceLabel} from '@/domain/no-show-presentation';
import {partitionGuestCare} from '@/domain/room-move-presentation';
import {useState} from 'react';
import NoShowSourceContext from './NoShowSourceContext';
import styles from './RoomMoveDisclosure.module.css';
import {GuestCaseNarrative} from './GuestCaseNarrative';

function CaseRow({row,context,repeated=false}:{row:GuestCase;context?:NoShowCurrentContext;repeated?:boolean}){
 return <div className={`fd-guest-row311 severity-${row.severity}`} data-guest-case={row.id}><div><NoShowSourceContext row={row} context={context}/><b>{row.guest} · {guestCaseEvidenceLabel(row)}</b><GuestCaseNarrative detail={row.detail} caseId={row.id} repeated={repeated}/><small>Case {row.id} · {row.location?`${row.location} · `:''}{row.status.replaceAll('_',' ')} · guest owner {row.guestOwner} · ops {row.opsOwner}{row.followUpStatus==='DUE'?` · FOLLOW-UP ${row.followUpDue||'DUE'}`:''}</small>{row.immediateAction&&!row.immediateAction.startsWith('AUTO_DETECTED')&&<p>Recorded action · {row.immediateAction}</p>}{row.followUpNote&&<p>Follow-up · {row.followUpNote}</p>}</div><span>{row.severity.toUpperCase()}</span></div>;
}

export function GuestCareSummaryRows({rows,context,compactNarratives=false}:{rows:GuestCase[];context?:NoShowCurrentContext;compactNarratives?:boolean}){
 const {history:routine,actionable:individual}=partitionGuestCare(rows);
 const [historyOpen,setHistoryOpen]=useState(false);
 const seen=new Set<string>();
 return <div className="fd-guest-list311">
  {individual.map(row=>{const key=JSON.stringify([row.guest,row.reservationID,row.category,row.roomId,row.location,row.blockedUnitIds,row.detail]);const repeated=compactNarratives&&seen.has(key);seen.add(key);return <CaseRow key={row.id} row={row} context={context} repeated={repeated}/>})}
  {routine.length>0&&<details className={styles.group} data-routine-room-moves onToggle={event=>setHistoryOpen(event.currentTarget.open)}><summary>{routine.length} routine room-move {routine.length===1?'record':'records'} <span>· history and beds</span></summary>{historyOpen&&<><p className={styles.qualification}>Recorded move history, not guest follow-ups or a count of beds awaiting inspection. Cleaning and physical readiness remain separate.</p>{routine.map(row=><CaseRow key={row.id} row={row} context={context}/>)}</>}</details>}
  {!rows.length&&<p className="fd-empty311">No open guest-care case is currently recorded.</p>}
 </div>;
}
