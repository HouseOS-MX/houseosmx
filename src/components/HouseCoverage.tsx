'use client';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {scheduleTouchesDate,scheduleActiveAt} from '@/domain/schedule-roster';
import type {ScheduleAssignment,ToolsState} from '@/domain/tools';
import {Card} from './Primitives';
import {StaffIdentity} from './StaffIdentity';
import {StandingResponsibilities} from './StandingResponsibilities';
import styles from '@/app/operations/overview/overview.module.css';
import type {ReactNode} from 'react';
import type {StaffCoverage} from '@/domain/staff-overview';
const coverageFunctions=['Front Desk','Cleaning','Bar','Activities','Night'];
export function HouseCoverage({operatingDate,assignments,scheduleStatus,projection,children,surface='house'}:{operatingDate:string;assignments:ScheduleAssignment[];scheduleStatus:ToolsState['scheduleStatus'];projection?:StaffCoverage;children?:ReactNode;surface?:'house'|'staff'}){
 const {profile,verification}=useAccessSession();
 if(projection)return <ProjectedHouseCoverage surface={surface} data={projection} operatingDate={operatingDate}>{children}</ProjectedHouseCoverage>;
 const staffView=surface==='staff'&&profile&&hasPermission(profile,'STAFF_OVERVIEW_VIEW');
 if(verification!=='AUTHENTICATED'||!profile||!hasPropertyAccess(profile,'8335835769864192')||!staffView&&!hasPermission(profile,'HOUSE_COVERAGE_VIEW'))return null;
 const fullSchedule=staffView||['TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW'].some(p=>hasPermission(profile,p as 'TOOLS'|'TOOLS_SCHEDULE'|'SCHEDULE_PROPERTY_VIEW'));
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()),nowMinutes=Number(parts.find(p=>p.type==='hour')?.value||0)*60+Number(parts.find(p=>p.type==='minute')?.value||0);
 const todayAssignments=assignments.filter(a=>scheduleTouchesDate(a,operatingDate)&&a.status==='PUBLISHED').sort((a,b)=>a.start.localeCompare(b.start));
 const assignmentIsActive=(a:ScheduleAssignment)=>scheduleActiveAt(a,operatingDate,nowMinutes);
 const leadAssignments=todayAssignments.filter(a=>a.function==='Management'||/(manager on duty|duty manager|house lead|house manager)/i.test(a.position)),houseLead=leadAssignments.find(assignmentIsActive)||leadAssignments[0],coverageRows=coverageFunctions.map(fn=>{const rows=todayAssignments.filter(a=>a.function===fn);return{fn,rows,active:rows.filter(assignmentIsActive)}});
 if(!fullSchedule)return <Card title="House coverage" meta={operatingDate} className={styles.coverage}><p className="policy">Full House coverage is unavailable with your current schedule access. No unassigned conclusion is drawn from a limited roster.</p><StandingResponsibilities surface={surface} className={styles.responsibilityGrid}/><p className={styles.responsibilityNote}>Apapacho area responsibility is not current shift assignment. Published schedule remains the attendance source.</p>{canAccessProductionPath(profile,'/tools/schedule')&&<div className={styles.coverageFooter}><a href="/tools/schedule">Open Schedule →</a></div>}{children}</Card>;
 return <Card title="House coverage" meta={scheduleStatus==="PUBLISHED"?`today · published schedule · ${operatingDate}`:`today · schedule ${scheduleStatus.toLowerCase()}`} className={styles.coverage}><div className={styles.coverageGrid}><div className={`${styles.coverageCell} ${styles.coverageLead}`}><span>Responsible for house</span><b>{houseLead?<StaffIdentity personId={houseLead.personId} name={houseLead.person} surface="COVERAGE" context={houseLead.id}/>:"Not assigned"}</b><small>{houseLead?`${houseLead.position} · ${houseLead.start}–${houseLead.end}${assignmentIsActive(houseLead)?" · on duty now":""}`:"No published House Lead / Manager on Duty assignment yet"}</small></div>{coverageRows.map(({fn,rows,active})=><div className={styles.coverageCell} key={fn}><span>{fn}</span><b>{active.length?active.map(r=><span className={styles.coveragePerson} key={r.id}><StaffIdentity personId={r.personId} name={r.person} surface="COVERAGE" context={r.id}/></span>):rows.length?<>Next: <StaffIdentity personId={rows[0].personId} name={rows[0].person} surface="COVERAGE" context={rows[0].id}/></>:"Not assigned"}</b><small>{active.length?active.map(r=>`${r.start}–${r.end}`).join(" · "):rows.length?`${rows[0].start}–${rows[0].end} · not on shift now`:"No published assignment"}</small></div>)}</div>{(staffView||profile&&hasPermission(profile,"HOUSE_COVERAGE_VIEW"))&&<><StandingResponsibilities surface={surface} className={styles.responsibilityGrid}/><p className={styles.responsibilityNote}>Apapacho area responsibility is not current shift assignment. Published schedule remains the attendance source.</p></>}<div className={styles.coverageFooter}><span>{todayAssignments.length?`${todayAssignments.length} published assignment${todayAssignments.length===1?"":"s"} today`:`No published schedule assignments for ${operatingDate}`}</span>{canAccessProductionPath(profile,'/tools/schedule')&&<a href="/tools/schedule">Open Schedule →</a>}</div>{children}</Card>;
}

/** Both Overview pages consume the same already-scoped published Schedule projection. */
function ProjectedHouseCoverage({data,operatingDate,children,surface}:{data:StaffCoverage;operatingDate:string;children?:ReactNode;surface:'house'|'staff'}){
 const {profile,verification}=useAccessSession();
 const staffView=surface==='staff'&&profile&&hasPermission(profile,'STAFF_OVERVIEW_VIEW');
 const canSchedule=profile&&hasPropertyAccess(profile,'8335835769864192')&&(staffView||['TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW','SCHEDULE_DEPARTMENT_VIEW','SCHEDULE_OWN_VIEW'].some(p=>hasPermission(profile,p as 'TOOLS')));
 if(verification!=='AUTHENTICATED'||!canSchedule)return null;
 const full=data.scope==='PROPERTY'&&(staffView||['TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW'].some(p=>hasPermission(profile,p as 'TOOLS')));
 if(full)return <HouseCoverage surface={surface} operatingDate={operatingDate} assignments={data.shifts.map(row=>({...row,date:operatingDate,status:'PUBLISHED' as const,location:'Apapacho'})) as ScheduleAssignment[]} scheduleStatus={data.scheduleStatus==='PUBLISHED'?'PUBLISHED':'DRAFT'}>{children}</HouseCoverage>;
 const functions=full?['Management',...coverageFunctions]:Array.from(new Set(data.shifts.map(r=>r.function)));
 return <Card title="House coverage" meta={`today · ${data.scheduleStatus?.toLowerCase()||'published'} schedule · ${operatingDate}`} className={styles.coverage}>
 {!full&&<p className="policy">{data.scope==='OWN'?'Your published assignments only.':'Your department’s published assignments only.'} Full House coverage is unavailable with your current schedule access. No unassigned conclusion is drawn from a limited roster.</p>}
 <div className={styles.coverageGrid}>{functions.map(fn=>{const rows=data.shifts.filter(r=>fn==='Management'?r.function==='Management'||/(manager on duty|duty manager|house lead|house manager)/i.test(r.position):r.function===fn),active=rows.filter(r=>r.active),shown=fn==='Management'?(active.length?active:rows).slice(0,1):active.length?active:rows.slice(0,1);return <div className={`${styles.coverageCell} ${fn==='Management'?styles.coverageLead:''}`} key={fn}><span>{fn==='Management'?'Responsible for house':fn}</span><b>{shown.length?shown.map(row=><span className={styles.coveragePerson} key={row.id}><StaffIdentity personId={row.personId} name={row.person} surface={hasPermission(profile,'HOUSE_COVERAGE_VIEW')?'COVERAGE':'SCHEDULE'} context={row.id}/></span>):'Not assigned'}</b><small>{shown.length?shown.map(r=>`${r.start}–${r.end}${r.endDate?` · ends ${r.endDate}`:''}${r.active?' · on duty now':' · published shift'}`).join(' · '):'No published assignment'}</small></div>})}</div>
 {hasPermission(profile,'HOUSE_COVERAGE_VIEW')&&<><StandingResponsibilities surface={surface} className={styles.responsibilityGrid}/><p className={styles.responsibilityNote}>Apapacho area responsibility is not current shift assignment. Published schedule remains the attendance source.</p></>}
 {children}<div className={styles.coverageFooter}><span>{data.shifts.length} visible published assignments</span>{canAccessProductionPath(profile,'/tools/schedule')&&<a href="/tools/schedule">Open Schedule →</a>}</div></Card>;
}
