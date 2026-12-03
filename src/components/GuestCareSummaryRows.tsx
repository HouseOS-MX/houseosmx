import type {GuestCase} from '@/domain/types';
import type {NoShowCurrentContext} from '@/domain/no-show-current';
import {guestCaseEvidenceLabel} from '@/domain/no-show-presentation';
import NoShowSourceContext from './NoShowSourceContext';
import {GuestCaseNarrative} from './GuestCaseNarrative';

function CaseRow({row,context,repeated=false}:{row:GuestCase;context?:NoShowCurrentContext;repeated?:boolean}){
 return <div className={`fd-guest-row311 severity-${row.severity}`} data-guest-case={row.id}><div><NoShowSourceContext row={row} context={context}/><b>{row.guest} · {guestCaseEvidenceLabel(row)}</b><GuestCaseNarrative detail={row.detail} caseId={row.id} repeated={repeated}/><small>Case {row.id} · {row.location?`${row.location} · `:''}{row.status.replaceAll('_',' ')} · guest owner {row.guestOwner} · ops {row.opsOwner}{row.followUpStatus==='DUE'?` · FOLLOW-UP ${row.followUpDue||'DUE'}`:''}</small>{row.immediateAction&&!row.immediateAction.startsWith("AUTO_DETECTED")&&<p>Recorded action · {row.immediateAction}</p>}{row.followUpNote&&<p>Follow-up · {row.followUpNote}</p>}</div><span>{row.severity.toUpperCase()}</span><a className="fd-link311" href={'#front-desk-case-'+encodeURIComponent(row.id)}>Case actions</a></div>;
}

export function GuestCareSummaryRows({rows,context,compactNarratives=false}:{rows:GuestCase[];context?:NoShowCurrentContext;compactNarratives?:boolean}){
 const seen=new Set<string>();
 return <div className="fd-guest-list311">
  {rows.map(row=>{const key=JSON.stringify([row.guest,row.reservationID,row.category,row.roomId,row.location,row.blockedUnitIds,row.detail]);const repeated=compactNarratives&&row.category!=="No-show"&&seen.has(key);seen.add(key);return <CaseRow key={row.id} row={row} context={context} repeated={repeated}/>})}
  {!rows.length&&<p className="fd-empty311">No guest-care cases need attention.</p>}
 </div>;
}
