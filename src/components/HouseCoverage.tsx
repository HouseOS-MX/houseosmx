'use client';
import type {ReactNode} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import type {ScheduleAssignment,ToolsState} from '@/domain/tools';
import type {CoverageShift,StaffCoverage} from '@/domain/staff-overview';
import {compactCoverageShifts,coverageClock,coverageSchedule,coverageShiftStatus} from '@/domain/house-coverage';
import {weekStartForDate} from '@/domain/schedule-roster';
import {Card} from './Primitives';
import {StaffIdentity} from './StaffIdentity';
import {StandingResponsibilities} from './StandingResponsibilities';
import styles from './HouseCoverageLayout.module.css';

function Shift({row,date,photoSurface='COVERAGE'}:{row:CoverageShift;date:string;photoSurface?:'COVERAGE'|'SCHEDULE'}){
 return <div className={styles.shift} data-coverage-shift={row.id}>
  <StaffIdentity personId={row.personId} name={row.person} surface={photoSurface} context={row.id}/>
  <small>{row.support&&<strong>Apoyo · </strong>}{row.date&&row.date!==date?`${row.date} · `:''}{row.start&&row.end?`${row.start}–${row.end}`:'Hours not set'}{row.endDate&&row.endDate!==date?` · ends ${row.endDate}`:''}<br/>{coverageShiftStatus(row,date)}</small>
 </div>;
}

export function HouseCoverage({operatingDate,assignments,scheduleStatus,projection,definitionState,children,surface='house'}:{operatingDate:string;assignments:ScheduleAssignment[];scheduleStatus:ToolsState['scheduleStatus'];projection?:StaffCoverage;definitionState?:Partial<ToolsState>;children?:ReactNode;surface?:'house'|'staff'}){
 const {profile,verification}=useAccessSession();
 const staffView=surface==='staff'&&profile&&hasPermission(profile,'STAFF_OVERVIEW_VIEW');
 const canSchedule=profile&&hasPropertyAccess(profile,'8335835769864192')&&(staffView||(projection?['TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW','SCHEDULE_DEPARTMENT_VIEW','SCHEDULE_OWN_VIEW'].some(p=>hasPermission(profile,p as 'TOOLS')):hasPermission(profile,'HOUSE_COVERAGE_VIEW')));
 if(verification!=='AUTHENTICATED'||!canSchedule)return null;
 const full=projection?projection.scope==='PROPERTY'&&(staffView||['TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW'].some(p=>hasPermission(profile,p as 'TOOLS'))):staffView||['TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW'].some(p=>hasPermission(profile,p as 'TOOLS'));
 const data=projection??{scope:full?'PROPERTY':'OWN',scheduleStatus,...coverageSchedule({...definitionState,scheduleAssignments:full?assignments:[]},operatingDate)};
 const canStanding=Boolean(staffView||hasPermission(profile,'HOUSE_COVERAGE_VIEW'));
 const photoSurface=hasPermission(profile,'HOUSE_COVERAGE_VIEW')||staffView?'COVERAGE' as const:'SCHEDULE' as const;
 const positions=full?data.cleaningPositions||[]:[],cleaning=data.shifts.filter(r=>r.function==='Cleaning');
 const additional=cleaning.filter(r=>!positions.some(p=>p.id===r.templateSlotId));
 const management=data.shifts.filter(r=>r.function==='Management'||/(manager on duty|duty manager|house lead|house manager)/i.test(r.position));
 const departments=full?['Front Desk','Bar','Activities','Night']:Array.from(new Set(data.shifts.map(r=>r.function))).filter(fn=>!['Cleaning','Management'].includes(fn));
 const clock=coverageClock(),weekRows=data.weekShifts||data.shifts;
 const compact=(rows:CoverageShift[])=>{
  const visible=compactCoverageShifts(rows,operatingDate);
  return <>{visible.map(row=><Shift key={row.id} row={row} date={operatingDate} photoSurface={photoSurface}/>)}{!rows.length?<small>No published assignment</small>:!visible.length?<small>Published shifts ended · see Details</small>:null}{visible.length<rows.length&&<small className={styles.more}>{rows.length-visible.length} other dated {rows.length-visible.length===1?'shift':'shifts'} in Details</small>}</>;
 };
 const scopeNote=!full?<p className="policy">Full House coverage is unavailable with your current schedule access. {data.scope==='DEPARTMENT'?'Your department’s':'Your'} published roster only; no unassigned conclusion is drawn outside this scope.</p>:null;
 const compose=({oversight,house,feedback}:{oversight:ReactNode;house:ReactNode;feedback:ReactNode})=><div className={styles.sections} data-house-coverage-layout>
  {canStanding&&<Card title="Operational oversight" meta="standing responsibilities · not shift attendance"><div className={styles.standingGrid}>{oversight}</div></Card>}
  <Card title="House coverage" meta={`published staffing · ${operatingDate}`}>
   {scopeNote}{operatingDate!==clock.date&&<p className="policy">House operating date {operatingDate} differs from CDMX calendar date {clock.date}. Current shift status is not established for this dated roster.</p>}
   <div className={styles.coverageGrid}>
    <div className={`${styles.cell} ${styles.lead}`}><div className={styles.singleStanding}>{house}</div>{management.length>0&&<div className={styles.duty}><span>Published management coverage</span>{compact(management)}</div>}</div>
    {departments.map(fn=><div className={styles.cell} key={fn}><span>{fn}</span>{compact(data.shifts.filter(r=>r.function===fn))}</div>)}
   </div>
   {feedback}
   <details className={styles.details}><summary>Full week &amp; coverage details</summary><p>Week of {weekStartForDate(operatingDate)} · published assignments only. Scheduled time does not prove attendance. Standing responsibilities do not assign shifts or change access.</p>{!management.length&&<p>{full?'No published management shift for this date.':'No management shift in this roster scope.'}</p>}<ul className={styles.weekList}>{weekRows.map(row=><li key={row.id}><span>{row.date||'Date not established'}<small>{row.function} · {row.position}</small></span><Shift row={row} date={row.date||operatingDate} photoSurface="SCHEDULE"/></li>)}</ul>{!weekRows.length&&<p>No published assignments in this authorized roster.</p>}</details>
   <div className={styles.footer}><span>{full?`${data.shifts.length} published assignment${data.shifts.length===1?'':'s'} for ${operatingDate}`:projection?`${data.shifts.length} visible published assignments · limited roster`:'Full roster unavailable'}</span>{canAccessProductionPath(profile,'/tools/schedule')&&<a href="/tools/schedule">Open Schedule →</a>}</div>{children}
  </Card>
  <Card title="Cleaning coverage" meta={`all defined positions · ${operatingDate}`}>
   {!full?<p className="policy">Full Cleaning coverage is unavailable with this roster scope. Only authorized recorded shifts are shown.</p>:!positions.length?<p className="policy">Cleaning position definitions are unavailable. Recorded published shifts remain below; no empty position is invented.</p>:null}
   {positions.length>0&&<div className={styles.cleaningGrid}>{positions.map(position=><div className={styles.cell} key={position.id} data-cleaning-position={position.id}><span>{position.name}</span>{cleaning.filter(r=>r.templateSlotId===position.id).map(row=><Shift key={row.id} row={row} date={operatingDate} photoSurface={photoSurface}/>)}{!cleaning.some(r=>r.templateSlotId===position.id)&&<small>No published shift for {operatingDate}</small>}</div>)}</div>}
   {additional.length>0&&<div className={styles.additional}><span>Additional published Cleaning coverage</span><div>{additional.map(row=><Shift key={row.id} row={row} date={operatingDate} photoSurface={photoSurface}/>)}</div></div>}
  </Card>
 </div>;
 return canStanding?<StandingResponsibilities surface={surface} render={compose}/>:compose({oversight:null,house:<small>Standing responsibility outside current access</small>,feedback:null});
}
