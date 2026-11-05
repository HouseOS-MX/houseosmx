import {MANUAL_PREFIX} from './manual-signals';
import {reportedProblem,type GuestSignalsPulse,type GuestSignalSummary} from './guest-experience-pulse';
import type {HouseSignal,HouseStandard} from '@/server/three-s-read';

/** Minimal server read: no allegation text, evidence, guest/source identity or investigation. */
export type StaffSignalRow=Pick<HouseSignal,'id'|'signal_key'|'detected_at'|'domain'|'title'|'severity'|'status'|'standard_id'>&{responsibleFunction?:string|null};
export type StaffSignalStandard=Pick<HouseStandard,'id'|'standard_key'|'domain'|'status'|'owner_function'>;

// Responsible function is historically free text. Only operational team names may
// cross this boundary; a person's name or an investigation note must not.
const teams=new Set(['Front Desk','Cleaning','Bar','Maintenance','Management','Activities','Night','Operations']);
function operationalTeam(value:string|null|undefined){
  if(typeof value!=='string')return null;
  const parts=value.split('/').map(part=>part.trim());
  return parts.length>0&&parts.every(part=>teams.has(part))?parts.join(' / '):null;
}

/** Explicit anonymous concern allowlist. Unknown/unreviewed concerns stay restricted. */
export function projectStaffGuestSignals(signals:readonly StaffSignalRow[],standards:readonly StaffSignalStandard[],canReadDetails=false):GuestSignalsPulse['signals']{
  const severity={INFO:1,WATCH:2,ATTENTION:3,CRITICAL:4};
  const stamp=(value:string)=>Number.isFinite(Date.parse(value))?Date.parse(value):0;
  const active=signals.filter(s=>s.domain==='GUEST_EXPERIENCE'&&(s.status==='WATCHING'||s.status==='ACTIVE'));
  const ordered=[...active].sort((a,b)=>severity[b.severity]-severity[a.severity]||Number(b.status==='ACTIVE')-Number(a.status==='ACTIVE')||stamp(b.detected_at)-stamp(a.detected_at)||a.id.localeCompare(b.id));
  const items:GuestSignalSummary[]=ordered.map(signal=>{
    const manual=signal.signal_key.startsWith(MANUAL_PREFIX);
    const base={title:manual?'Management review required':'Guest experience signal',severity:signal.severity,status:signal.status};
    const standard=standards.find(s=>s.id===signal.standard_id&&s.domain===signal.domain&&s.status==='ACTIVE');
    const approved=manual?reportedProblem(signal.title,standard?.standard_key):{};
    if(!approved.category||!approved.description)return base;
    return {...base,title:signal.title,...approved,
      responsibleFunction:operationalTeam(signal.responsibleFunction)||operationalTeam(standard?.owner_function),
      ...(canReadDetails?{href:'/operations/signals?signal='+encodeURIComponent(signal.id)}:{})};
  });
  const first=items[0];
  return {sourceStatus:'CURRENT',active:active.length,attention:active.filter(s=>s.severity==='ATTENTION'||s.severity==='CRITICAL').length,
    strongest:first?{title:first.title,severity:first.severity,status:first.status}:null,items};
}
