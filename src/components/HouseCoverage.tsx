'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import type {ScheduleAssignment,ToolsState} from '@/domain/tools';
import {staffOverviewAccess,type CoverageShift,type StaffCoverage} from '@/domain/staff-overview';
import {coverageActivityOwner,type CoverageActivityOwnerSource} from '@/domain/coverage-activity-owner';
import {coverageClock,coverageSchedule,coverageShiftStatus} from '@/domain/house-coverage';
import {scheduleInterval} from '@/domain/schedule-roster';
import {compactCoverageSegments} from '@/domain/coverage-compact-segments';
import {Card} from './Primitives';
import {StaffIdentity} from './StaffIdentity';
import {StandingResponsibilities} from './StandingResponsibilities';
import {CoverageShiftGroups} from './CoverageShiftGroups';
import {ApapachoOnCallIndicator} from './ApapachoOnCallIndicator';
import styles from './HouseCoverageLayout.module.css';

// Apapacho’s standing Maintenance contact is independent of dated roster coverage.
const regularMaintenance = {personId:'PERSON-412a02fb-4de4-47f2-a9e5-99c1a4a2320b',name:'Samuel'};

function Shift({row,date,showStatus,photoSurface='COVERAGE',showIdentity=true,standingIdentity=true,showPosition=false,showDate=false,activityTitle}:{row:CoverageShift;date:string;showStatus:boolean;currentSource:boolean;photoSurface?:'COVERAGE'|'SCHEDULE';showIdentity?:boolean;standingIdentity?:boolean;showPosition?:boolean;showDate?:boolean;activityTitle?:string}){
 const status=showStatus?coverageShiftStatus(row,date):null;
 return <div className={styles.shift} data-coverage-shift={row.id} data-shared-standing-identity={!showIdentity&&standingIdentity?true:undefined}>
  {showIdentity&&<StaffIdentity personId={row.personId} name={row.person} surface={photoSurface} context={row.id} nameSuffix={<ApapachoOnCallIndicator personId={row.personId}/>}/>}
  {showPosition&&<span className={styles.shiftPosition}>{row.position}</span>}
  <small>{activityTitle&&<>{activityTitle} · </>}{row.support&&<strong>Apoyo · </strong>}{row.date&&(showDate||row.date!==date)?`${row.date} · `:''}{row.start&&row.end?`${row.start}–${row.end}`:'Hours not set'}{row.endDate&&row.endDate!==date?` · ends ${row.endDate}`:''}{showStatus&&<><br/><span aria-label={status==='Scheduled now'?'Scheduled now':undefined}>{status}</span></>}</small>
 </div>;
}

export function HouseCoverage({operatingDate,assignments,scheduleStatus,projection,definitionState,activitySource,children,surface='house',currentSource=false}:{operatingDate:string;assignments:ScheduleAssignment[];scheduleStatus:ToolsState['scheduleStatus'];projection?:StaffCoverage;definitionState?:Partial<ToolsState>;activitySource?:CoverageActivityOwnerSource;children?:ReactNode;surface?:'house'|'staff';currentSource?:boolean}){
 const {profile,verification}=useAccessSession();
 const [clockTick,setClockTick]=useState(0);
 const staffView=surface==='staff'&&profile&&hasPermission(profile,'STAFF_OVERVIEW_VIEW');
 const canSchedule=profile&&hasPropertyAccess(profile,'8335835769864192')&&(staffView||(projection?['TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW','SCHEDULE_DEPARTMENT_VIEW','SCHEDULE_OWN_VIEW'].some(p=>hasPermission(profile,p as 'TOOLS')):hasPermission(profile,'HOUSE_COVERAGE_VIEW')));
 const full=profile&&(projection?projection.scope==='PROPERTY'&&(staffView||['TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW'].some(p=>hasPermission(profile,p as 'TOOLS'))):staffView||['TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW'].some(p=>hasPermission(profile,p as 'TOOLS')));
 const data=projection??{scope:full?'PROPERTY':'OWN',scheduleStatus,...coverageSchedule({...definitionState,scheduleAssignments:full?assignments:[]},operatingDate)};
 const confirmed=currentSource&&verification==='AUTHENTICATED'&&Boolean(canSchedule);
 const transitions=JSON.stringify(confirmed?data.shifts.flatMap(row=>{const interval=row.date?scheduleInterval({...row,date:row.date}):null;return interval?[interval.start,interval.end]:[]}):[]);
 useEffect(()=>{
  if(!confirmed)return;
  // One next-boundary wake-up, not a polling loop or source refresh. Existing reads
  // still own source freshness; this only expires/starts the displayed shift status.
  const now=Date.now(),date=coverageClock().date,midnight=Date.parse(date+'T00:00:00-06:00')+86400000;
  const next=Math.min(midnight,...(JSON.parse(transitions) as number[]).map(minute=>minute*60000+21600000).filter(at=>at>now));
  const update=()=>setClockTick(n=>n+1),timer=setTimeout(update,Math.max(1,next-now));
  window.addEventListener?.('focus',update);window.addEventListener?.('pageshow',update);if(typeof document!=='undefined')document.addEventListener?.('visibilitychange',update);
  return()=>{clearTimeout(timer);window.removeEventListener?.('focus',update);window.removeEventListener?.('pageshow',update);if(typeof document!=='undefined')document.removeEventListener?.('visibilitychange',update)};
 },[confirmed,transitions,clockTick]);
 if(verification!=='AUTHENTICATED'||!canSchedule)return null;
 const canStanding=Boolean(staffView||hasPermission(profile,'HOUSE_COVERAGE_VIEW'));
 const activityOwner=coverageActivityOwner(activitySource,operatingDate,staffOverviewAccess(profile,surface).programming);
 const activityLead=activityOwner?.officialLead;
 // Only the explicit published assignment link establishes same-activity coverage.
 // A generic role is not a second person; named/Person-bound leads stay distinct.
 const linkedActivity=(row:CoverageShift)=>row.function==='Activities'&&row.date===operatingDate&&Boolean(row.person.trim()&&scheduleInterval({...row,date:row.date})&&activityOwner?.activity&&row.activityId===activityOwner.activity.id);
 const genericActivityCovered=confirmed&&activityOwner?.state==='CURRENT'&&activityOwner.asOf!==null
  &&!activityOwner.activity?.activityBrief?.personId&&/^event\s+leads?$/i.test((activityLead||activityOwner.activity?.owner||'').trim())&&data.shifts.some(linkedActivity);
 const activityOwnership=genericActivityCovered?null:activityOwner?.activity?<div className={activityLead?styles.shift:styles.activityOwner} data-coverage-activity-owner={activityOwner.activity.id}>{activityLead?<><StaffIdentity personId={activityOwner.activity.activityBrief?.personId} name={activityLead} surface="PEOPLE"/><small>Activity lead · {activityOwner.activity.title}</small></>:<><b>{activityOwner.activity.owner.trim()||'Not recorded'}</b><small>Activity owner · {activityOwner.activity.title}</small><small>Calendar · {activitySource!.date}{activityOwner.state!=='CURRENT'?` · ${activityOwner.state.replaceAll('_',' ')}${activityOwner.asOf?` · ${activityOwner.asOf}`:''}`:''}</small></>}</div>:activityOwner?.state==='LOADING'?<small className={styles.activityOwner}>Reading saved Activity owner…</small>:activityOwner?.state==='UNAVAILABLE'?<small className={styles.activityOwner}>Activity owner unavailable for this roster date.</small>:null;
 const photoSurface=hasPermission(profile,'HOUSE_COVERAGE_VIEW')||staffView?'COVERAGE' as const:'SCHEDULE' as const;
 const management=data.shifts.filter(r=>r.function==='Management'||/(manager on duty|duty manager|house lead|house manager)/i.test(r.position));
 // A published, explicitly named daily responsibility supersedes the standing
 // identity for this date, even before its shift starts. Other Management work
 // is not authority to replace the House responsible person.
 const datedHouse=full&&canStanding?management.filter(row=>row.function==='Management'&&row.date===operatingDate&&/^(house responsible|responsible for house)$/i.test(row.position.trim())):[];
 const departmental=data.shifts.filter(r=>!management.some(m=>m.id===r.id));
 // Reuse the redundant lead tile only in full House coverage. The schedule,
 // department visibility and activity ownership stay independent.
 const barbacks=full&&surface==='house'&&genericActivityCovered
  ?departmental.filter(row=>row.function==='Bar'&&/^bar\s*back(?:\s*·\s*.+)?$/i.test(row.position.trim()))
  :[];
 const positions=full?data.cleaningPositions||[]:[],cleaning=departmental.filter(r=>r.function==='Cleaning');
 const additional=cleaning.filter(r=>!positions.some(p=>p.id===r.templateSlotId));
 const cleaningSlots=positions.map(position=>({position,shifts:cleaning.filter(row=>row.templateSlotId===position.id)}));
 const staffedSlots=cleaningSlots.filter(slot=>slot.shifts.length);
 const emptySlots=cleaningSlots.filter(slot=>!slot.shifts.length);
 const recordedDepartments=Array.from(new Set(departmental.map(r=>r.function))).filter(fn=>!['Cleaning','Management'].includes(fn));
 const maintenanceLayout=surface==='house'&&Boolean(full)&&Boolean(projection);
 const departments=full?Array.from(new Set(['Front Desk','Bar','Activities','Night',...(maintenanceLayout?['Maintenance']:[]),...recordedDepartments])):recordedDepartments;
 const clock=coverageClock(),canOpenSchedule=canAccessProductionPath(profile,'/tools/schedule');
 const roster=(rows:CoverageShift[],showIdentity=true,emptyLabel='No published assignment')=>{
  return <>{rows.map(row=><Shift key={row.id} row={row} date={operatingDate} showStatus={(confirmed&&operatingDate===clock.date)||!row.date} currentSource={confirmed} photoSurface={photoSurface} showIdentity={showIdentity}/>)}{!rows.length&&<small>{emptyLabel}</small>}</>;
 };
 const compactSegments=(rows:CoverageShift[])=>{
  const compact=compactCoverageSegments(rows,operatingDate,confirmed&&operatingDate===clock.date);
  return <>{compact.sharedRole&&<small>{compact.sharedRole}</small>}{compact.segments.map(({row,role,label,detailLabel,status})=><div key={row.id} className={styles.shift} data-coverage-shift={row.id}><small>{row.support&&<strong>Apoyo · </strong>}{!compact.sharedRole&&role?role+' · ':''}<span aria-label={detailLabel}>{label}</span>{status&&!compact.sharedStatus&&<> · <span aria-label={status.startsWith('Scheduled now')?'Scheduled now':undefined}>{status}</span></>}</small></div>)}{compact.sharedStatus&&<small data-shared-coverage-status><span aria-label={compact.sharedStatus==='Scheduled now'?'Scheduled now':undefined}>{compact.sharedStatus}</span></small>}</>;
 };
 const groupedRoster=(rows:CoverageShift[],emptyLabel='No published assignment',datedSegments=false)=><><CoverageShiftGroups rows={rows} photoSurface={photoSurface} groupAcrossDates={datedSegments} renderSegments={['Night','Bar'].includes(rows[0]?.function)?compactSegments:undefined} renderShift={(row,showIdentity)=><Shift row={row} date={operatingDate} showStatus={(confirmed&&operatingDate===clock.date)||!row.date} currentSource={confirmed} photoSurface={photoSurface} showIdentity={showIdentity} showPosition={!showIdentity} showDate={datedSegments} standingIdentity={false} activityTitle={linkedActivity(row)?activityOwner?.activity?.title:undefined}/>}/>{!rows.length&&<small>{emptyLabel}</small>}</>;
 const maintenanceRoster=(shifts:CoverageShift[])=>{
  const regularHasShift=shifts.some(row=>row.personId===regularMaintenance.personId);
  return <>
   {!regularHasShift&&<div className={`${styles.singleStanding} ${styles.nightStanding}`}>
    <div><b><StaffIdentity personId={regularMaintenance.personId} name={regularMaintenance.name} surface="PEOPLE" nameSuffix={<ApapachoOnCallIndicator personId={regularMaintenance.personId}/>}/></b></div>
    <small className={styles.nightNote}>Schedule not set</small>
   </div>}
   {shifts.length>0&&groupedRoster(shifts)}
  </>;
 };
 const scopeNote=!full?<p className="policy">Full House coverage is unavailable with your current schedule access. {data.scope==='DEPARTMENT'?'Your department’s':'Your'} published roster only; no unassigned conclusion is drawn outside this scope.</p>:null;
 const compose=({oversight,house,night,feedback,housePersonId=null,housePersonName=null}:{oversight:ReactNode;house:ReactNode;night:ReactNode;feedback:ReactNode;housePersonId?:string|null;housePersonName?:string|null})=>{
 const sharedManagement=datedHouse.length?datedHouse:management.filter(row=>housePersonId&&row.personId===housePersonId),otherManagement=management.filter(row=>!sharedManagement.includes(row));
 const houseIdentity=datedHouse.length?<div data-standing-responsibility="house" data-dated-house-responsibility><span>Responsible for house</span>{datedHouse.filter((row,index,rows)=>!rows.slice(0,index).some(prior=>row.personId?prior.personId===row.personId:prior.id===row.id)).map(row=><b key={row.personId||row.id}><StaffIdentity personId={row.personId} name={row.personId&&row.personId===housePersonId&&housePersonName?housePersonName:row.person} surface={photoSurface} context={row.id} nameSuffix={<ApapachoOnCallIndicator personId={row.personId}/>}/></b>)}<small>Published responsibility · {operatingDate}</small></div>:house;
 return <div className={styles.sections} data-house-coverage-layout>
  <Card title="House coverage" meta={<span className={styles.headerMeta}><span>{operatingDate} · CDMX calendar</span>{canOpenSchedule&&<a href="/tools/schedule">Open Schedule →</a>}</span>}>
   {canStanding&&<div className={styles.group} data-coverage-group="oversight"><div className={styles.groupHeading}><h4>Operational oversight</h4><small>standing responsibilities · not shift attendance · green dot: On call 24/7</small></div><div className={styles.standingGrid}>{oversight}</div></div>}
   <div className={styles.group} data-coverage-group="house"><div className={styles.groupHeading}><h4>House team</h4></div>
   {scopeNote}{operatingDate!==clock.date?<p className="policy">Roster date {operatingDate} differs from CDMX calendar date {clock.date}. Current shift status is not established for this dated roster.</p>:!confirmed&&<p className="policy">Last confirmed roster · current shift status unavailable.</p>}
   <div className={styles.coverageGrid}>
    <div className={`${styles.cell} ${styles.lead}`}><div className={styles.leadContent}><div className={styles.singleStanding}>{houseIdentity}</div>{sharedManagement.length>0&&<div className={styles.standingShifts}>{roster(sharedManagement,false)}</div>}{otherManagement.length>0&&<div className={styles.duty}><span>Published management coverage</span>{roster(otherManagement)}</div>}</div></div>
    <div className={`${styles.departmentRows}${maintenanceLayout?' '+styles.maintenanceLayout:''}`}>{departments.map(fn=>{const shifts=departmental.filter(r=>r.function===fn&&!barbacks.includes(r));
     if(fn==='Bar'&&barbacks.length&&!shifts.length)return null;
     if(fn==='Activities'&&barbacks.length){
      return <div key={fn} className={`${styles.cell} ${styles.departmentRow} ${styles.withBarback}`} data-coverage-department={fn}>
       <div className={styles.nightColumn} data-coverage-role="Barback"><span>Barback</span><div className={styles.departmentPeople}>{groupedRoster(barbacks,'',barbacks.length>1)}</div></div>
       <div className={styles.nightColumn}><span>Activities</span><div className={styles.departmentPeople}>{groupedRoster(shifts)}</div></div>
      </div>;
     }
     if(fn==='Night'&&canStanding&&shifts.length){
      return <div key={fn} className={`${styles.cell} ${styles.departmentRow} ${styles.pairedNight}`} data-coverage-department={fn}>
       <div className={styles.nightColumn}><span>Published Night coverage</span><div className={styles.departmentPeople}>{groupedRoster(shifts,'No published assignment',true)}</div></div>
       <div className={styles.nightColumn}><span>Night</span><div className={`${styles.singleStanding} ${styles.nightStanding}`}>{night}</div></div>
      </div>;
     }
     return <div className={`${styles.cell} ${styles.departmentRow}`} key={fn} data-coverage-department={fn}><span>{fn==='Activities'&&!activityLead&&!genericActivityCovered?'Activities staffing':fn}</span><div className={styles.departmentPeople}>{fn==='Activities'&&activityOwnership}{fn==='Night'&&canStanding?<><div className={`${styles.singleStanding} ${styles.nightStanding}`}>{night}<small className={styles.nightNote}>Schedule not set</small></div></>:fn==='Maintenance'&&maintenanceLayout&&canStanding?maintenanceRoster(shifts):fn==='Activities'&&activityLead&&!shifts.length?null:groupedRoster(shifts,fn==='Activities'?'No published Activities shift':'No published assignment',fn==='Night')}</div></div>})}</div>
   </div>
   </div>
   <div className={styles.group} data-coverage-group="cleaning"><div className={styles.groupHeading}><h4>Cleaning coverage</h4><small>all defined positions</small></div>
   {!full?<p className="policy">Full Cleaning coverage is unavailable with this roster scope. Only authorized recorded shifts are shown.</p>:!positions.length?<p className="policy">Cleaning position definitions are unavailable. Recorded published shifts remain below; no empty position is invented.</p>:null}
   {positions.length>0&&<div className={styles.cleaningGrid}>
    {staffedSlots.map(({position,shifts})=><div className={styles.cell} key={position.id} data-cleaning-position={position.id}>
     <span>{position.name}</span>{groupedRoster(shifts)}
    </div>)}
    {emptySlots.length>0&&<div className={styles.cell}>
     <small>No published shift for {operatingDate}</small>
     <ul className={styles.emptyPositions}>{emptySlots.map(({position})=><li key={position.id} data-cleaning-position={position.id}>{position.name}</li>)}</ul>
    </div>}
   </div>}
   {additional.length>0&&<div className={styles.additional}><span>Additional published Cleaning coverage</span><div>{roster(additional)}</div></div>}
   </div>{feedback}{children}
  </Card>
 </div>;
 };
 return canStanding?<StandingResponsibilities showLinkControls={false} surface={surface} render={compose}/>:compose({oversight:null,house:<small>Standing responsibility outside current access</small>,night:null,feedback:null});
}
