import type {GuestCase} from '@/domain/types';
import type {NoShowCurrentContext} from '@/domain/no-show-current';
import {guestCaseEvidenceLabel} from '@/domain/no-show-presentation';
import NoShowSourceContext from './NoShowSourceContext';

function CaseRow({row,context}:{row:GuestCase;context?:NoShowCurrentContext}){
 return <div className={`fd-guest-row311 severity-${row.severity}`} data-guest-case={row.id}><div><NoShowSourceContext row={row} context={context}/><b>{row.guest} · {guestCaseEvidenceLabel(row)}</b><p>{row.detail}</p><small>{row.location?`${row.location} · `:''}{row.status.replaceAll('_',' ')} · guest owner {row.guestOwner} · ops {row.opsOwner}{row.followUpStatus==='DUE'?` · FOLLOW-UP ${row.followUpDue||'DUE'}`:''}</small></div><span>{row.severity.toUpperCase()}</span><a className="fd-link311" href={'#front-desk-case-'+encodeURIComponent(row.id)}>Case actions</a></div>;
}

export function GuestCareSummaryRows({rows,context}:{rows:GuestCase[];context?:NoShowCurrentContext}){
 return <div className="fd-guest-list311">
  {rows.map(row=><CaseRow key={row.id} row={row} context={context}/>)}
  {!rows.length&&<p className="fd-empty311">No guest-care cases need attention.</p>}
 </div>;
}
