'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import type {ScheduleAssignment,ToolsState} from '@/domain/tools';
import {staffOverviewAccess,type CoverageShift,type StaffCoverage} from '@/domain/staff-overview';
import {coverageActivityOwner,type CoverageActivityOwnerSource} from '@/domain/coverage-activity-owner';
import {coverageClock,coverageSchedule,coverageShiftStatus} from '@/domain/house-coverage';
import {validStaffIdentifier} from '@/domain/staff-identity';
import {scheduleInterval,scheduleTouchesDate} from '@/domain/schedule-roster';
import {compactCoverageSegments} from '@/domain/coverage-compact-segments';
import {Card} from './Primitives';
import {StaffIdentity} from './StaffIdentity';
import {StandingResponsibilities} from './StandingResponsibilities';
import {CoverageShiftGroups,isBarback} from './CoverageShiftGroups';
import {ApapachoOnCallIndicator} from './ApapachoOnCallIndicator';
import styles from './HouseCoverageLayout.module.css';

// Apapacho’s standing Maintenance contact is independent of dated roster coverage.
const regularMaintenance = {personId:'PERSON-412a02fb-4de4-47f2-a9e5-99c1a4a2320b',name:'Samuel'};

// Only compact confirmed consecutive shifts for the same registered person.
// The complete roster remains available to Shift details and the status timer.
function overnightDetails(rows:CoverageShift[],date:string){
 const starts=new Set(rows.filter(row=>row.date===date&&validStaffIdentifier(row.personId)&&scheduleInterval({...row,date})).map(row=>row.personId));
 return new Set(rows.filter(row=>row.date&&row.date<date&&starts.has(row.personId)&&scheduleTouchesDate({...row,date:row.date},date)));
}

function ShiftStatus({status}:{status:string|null}){
 if(!status)return null;
 const current=status.startsWith('Scheduled now');
 if(status==='Hours not set'||status.includes('date not established'))return <span> · {status}</span>;
 return <>
  {current&&<span className={styles.now} aria-label="Scheduled now">Now</span>}
  <span className={styles.extra}> · {status}</span>
 </>;
}

function Shift({row,date,showStatus,expanded,previousNight,photoSurface='COVERAGE',showIdentity=true,standingIdentity=true,showPosition=false,activityTitle}:{row:CoverageShift;date:string;showStatus:boolean;expanded:boolean;previousNight:boolean;photoSurface?:'COVERAGE'|'SCHEDULE';showIdentity?:boolean;standingIdentity?:boolean;showPosition?:boolean;activityTitle?:string}){
 const status=showStatus?coverageShiftStatus(row,date):null;
 const hours=row.start&&row.end?row.start+'–'+row.end:'Hours not set';
 const full=(row.date?row.date+' · ':'')+hours+(row.endDate&&row.endDate!==row.date?' · ends '+row.endDate:'');
 const earlier=previousNight||row.date&&row.date<date&&status==='Ended';
 return <div className={styles.shift} data-coverage-shift={row.id} data-previous-night={earlier||undefined} data-shared-standing-identity={!showIdentity&&standingIdentity?true:undefined}>
  {showIdentity&&<StaffIdentity personId={row.personId} name={row.person} surface={photoSurface} context={row.id} nameSuffix={<ApapachoOnCallIndicator personId={row.personId}/>}/>}
  {showPosition&&<span className={styles.shiftPosition}>{row.position}</span>}
  <small title={row.date!==date||row.endDate&&row.endDate!==date?full:row.date}>
   {activityTitle&&<>{activityTitle} · </>}{row.support&&<strong>Apoyo · </strong>}
   {expanded||(!showStatus&&row.date!==date)?<>
    {row.date&&<><time>{row.date}</time> · </>}
    <span className={styles.hours}>{hours}</span>
    {row.endDate&&row.endDate!==row.date&&<> · ends <time>{row.endDate}</time></>}
   </>:hours}
   {status&&status!==hours&&<ShiftStatus status={status}/>}
  </small>
 </div>;
}

export function HouseCoverage({operatingDate,assignments,scheduleStatus,projection,definitionState,activitySource,children,surface='house',currentSource=false}:{operatingDate:string;assignments:ScheduleAssignment[];scheduleStatus:ToolsState['scheduleStatus'];projection?:StaffCoverage;definitionState?:Partial<ToolsState>;activitySource?:CoverageActivityOwnerSource;children?:ReactNode;surface?:'house'|'staff';currentSource?:boolean}){
 const {profile,verification}=useAccessSession();
 const [expanded,setExpanded]=useState(false);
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
 // Calendar roles are not people, even when the roster has no linked shift.
 const genericActivityRole=!(activityLead&&activityOwner?.activity?.activityBrief?.personId?.trim())
  &&/^event\s+leads?$/i.test((activityLead||activityOwner?.activity?.owner||'').trim());
 const genericActivityCovered=genericActivityRole&&confirmed&&activityOwner?.state==='CURRENT'&&activityOwner.asOf!==null
  &&!activityOwner.activity?.activityBrief?.personId&&data.shifts.some(linkedActivity);
 const leadScheduled=Boolean(activityLead&&activityOwner?.activity?.activityBrief?.personId&&data.shifts.some(row=>linkedActivity(row)&&row.personId===activityOwner.activity?.activityBrief?.personId));
 const activityOwnership=genericActivityRole?null:leadScheduled?<small className={styles.extra}>Activity lead · {activityLead}</small>:activityOwner?.activity?<div className={activityLead?styles.shift:styles.activityOwner} data-coverage-activity-owner={activityOwner.activity.id}>{activityLead?<><StaffIdentity personId={activityOwner.activity.activityBrief?.personId} name={activityLead} surface="PEOPLE"/><small>Activity lead · {activityOwner.activity.title}</small></>:<><b>{activityOwner.activity.owner.trim()||'Not recorded'}</b><small>Activity owner · {activityOwner.activity.title}</small><small>Calendar · {activitySource!.date}{activityOwner.state!=='CURRENT'?` · ${activityOwner.state.replaceAll('_',' ')}${activityOwner.asOf?` · ${activityOwner.asOf}`:''}`:''}</small></>}</div>:activityOwner?.state==='LOADING'?<small className={styles.activityOwner}>Reading saved Activity owner…</small>:activityOwner?.state==='UNAVAILABLE'?<small className={styles.activityOwner}>Activity owner unavailable for this roster date.</small>:null;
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
  ?departmental.filter(isBarback)
  :[];
 const positions=full?data.cleaningPositions||[]:[],cleaning=departmental.filter(r=>r.function==='Cleaning');
 const additional=cleaning.filter(r=>!positions.some(p=>p.id===r.templateSlotId));
 const cleaningSlots=positions.map(position=>({position,shifts:cleaning.filter(row=>row.templateSlotId===position.id)}));
 const staffedSlots=cleaningSlots.filter(slot=>slot.shifts.length);
 const emptySlots=cleaningSlots.filter(slot=>!slot.shifts.length);
 const openings=full&&confirmed?data.openings??[]:[];
 const recordedDepartments=Array.from(new Set(departmental.map(r=>r.function))).filter(fn=>!['Cleaning','Management'].includes(fn));
 const maintenanceLayout=surface==='house'&&Boolean(full)&&Boolean(projection);
 const departments=full?Array.from(new Set(['Front Desk','Bar','Activities','Night',...(maintenanceLayout?['Maintenance']:[]),...recordedDepartments])):recordedDepartments;
 const clock=coverageClock(),canOpenSchedule=canAccessProductionPath(profile,'/tools/schedule');
 const previousNights=confirmed&&operatingDate===clock.date?overnightDetails(data.shifts,operatingDate):new Set<CoverageShift>();
 const roster=(rows:CoverageShift[],showIdentity=true,emptyLabel='No published assignment')=>{
  return <>{rows.map(row=><Shift expanded={expanded} previousNight={previousNights.has(row)} key={row.id} row={row} date={operatingDate} showStatus={(confirmed&&operatingDate===clock.date)||!row.date} photoSurface={photoSurface} showIdentity={showIdentity}/>)}{!rows.length&&<small>{emptyLabel}</small>}</>;
 };
 const compactSegments=(rows:CoverageShift[])=>{
  const compact=compactCoverageSegments(rows,operatingDate,confirmed&&operatingDate===clock.date);
  return <>
   {compact.sharedRole&&<small className={styles.extra}>{compact.sharedRole}</small>}
   {compact.segments.map(({row,role,label,detailLabel,status})=>
    <div key={row.id} className={styles.shift} data-coverage-shift={row.id}
      data-previous-night={previousNights.has(row)||row.date&&row.date<operatingDate&&status?.startsWith('Ended')||undefined}>
     <small title={[role,detailLabel,status].filter(Boolean).join(' · ')}>
      {row.support&&<strong>Apoyo · </strong>}
      {!compact.sharedRole&&role&&<span className={styles.extra}>{role} · </span>}
      <span aria-label={detailLabel}>{expanded&&detailLabel?detailLabel:status&&detailLabel?row.start+'–'+row.end:label}</span>
      {!compact.sharedStatus&&<ShiftStatus status={status}/>}
     </small>
    </div>)}
   {compact.sharedStatus&&<small data-shared-coverage-status><ShiftStatus status={compact.sharedStatus}/></small>}
  </>;
 };
 const groupedRoster=(rows:CoverageShift[],emptyLabel='No published assignment',datedSegments=false)=><><CoverageShiftGroups rows={rows} photoSurface={photoSurface} groupAcrossDates={datedSegments} renderSegments={['Night','Bar','Front Desk'].includes(rows[0]?.function)?compactSegments:undefined} renderShift={(row,showIdentity)=><Shift expanded={expanded} previousNight={previousNights.has(row)} row={row} date={operatingDate} showStatus={(confirmed&&operatingDate===clock.date)||!row.date} photoSurface={photoSurface} showIdentity={showIdentity} showPosition={!showIdentity} standingIdentity={false} activityTitle={linkedActivity(row)?activityOwner?.activity?.title:row.function==='Activities'&&row.activityId&&row.date===operatingDate&&activityOwner?row.position:undefined}/>}/>{!rows.length&&<small>{emptyLabel}</small>}</>;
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
 const compose=({oversight,house,night,feedback,nightPersonId,housePersonId=null,housePersonName=null}:{oversight:ReactNode;house:ReactNode;night:ReactNode;feedback:ReactNode;nightPersonId?:string|null;housePersonId?:string|null;housePersonName?:string|null})=>{
 const sharedManagement=datedHouse.length?datedHouse:management.filter(row=>housePersonId&&row.personId===housePersonId),otherManagement=management.filter(row=>!sharedManagement.includes(row));
 const houseIdentity=datedHouse.length?<div data-standing-responsibility="house" data-dated-house-responsibility><span>Responsible for house</span>{datedHouse.filter((row,index,rows)=>!rows.slice(0,index).some(prior=>row.personId?prior.personId===row.personId:prior.id===row.id)).map(row=><b key={row.personId||row.id}><StaffIdentity personId={row.personId} name={row.personId&&row.personId===housePersonId&&housePersonName?housePersonName:row.person} surface={photoSurface} context={row.id} nameSuffix={<ApapachoOnCallIndicator personId={row.personId}/>}/></b>)}<small>Published responsibility · {operatingDate}</small></div>:house;
 return <div className={styles.sections} data-house-coverage-layout data-shift-details={expanded}>
  <Card title="House coverage" meta={<span className={styles.headerMeta}><span>{operatingDate} · CDMX calendar</span>{(data.shifts.length>0||emptySlots.length>0)&&<button type="button" className={styles.toggle} aria-pressed={expanded} onClick={()=>setExpanded(value=>!value)}>Shift details</button>}{canOpenSchedule&&<a href="/tools/schedule">Open Schedule →</a>}</span>}>
   {canStanding&&<div className={styles.group} data-coverage-group="oversight"><div className={styles.groupHeading}><h4>Operational oversight</h4><small>standing responsibilities · not shift attendance · green dot: On call 24/7</small></div><div className={styles.standingGrid}>{oversight}</div></div>}
   <div className={styles.group} data-coverage-group="house"><div className={styles.groupHeading}><h4>House team</h4><small>Published shifts · Now means scheduled</small></div>
   {scopeNote}{operatingDate!==clock.date?<p className="policy">Roster date {operatingDate} differs from CDMX calendar date {clock.date}. Current shift status is not established for this dated roster.</p>:!confirmed&&<p className="policy">Last confirmed roster · current shift status unavailable.</p>}
   {openings.length>0&&<div className={styles.openings} aria-label="Unassigned timed shifts">
    <b>Unassigned</b>
    {openings.map(slot=><span key={slot.id}>{slot.name} · {slot.start}–{slot.end}{slot.end<slot.start?' +1 day':''}{slot.remaining>1?' × '+slot.remaining:''}</span>)}
    {canOpenSchedule&&<a href={'/tools/schedule?day='+operatingDate}>View day →</a>}
   </div>}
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
      // Only a confirmed standing Person link can share a tile with a published shift.
      const contactRows=shifts.filter(row=>nightPersonId&&row.personId===nightPersonId);
      const others=shifts.filter(row=>!contactRows.includes(row));
      // In compact view retain the contact even if their only hours ended this morning.
      const showContactShift=contactRows.some(row=>expanded||!confirmed||!row.date||row.date>=operatingDate||coverageShiftStatus(row,operatingDate)!=='Ended');
      return <div key={fn} className={`${styles.cell} ${styles.departmentRow} ${styles.pairedNight}`} data-coverage-department={fn}>
       {others.length>0&&<div className={styles.nightColumn}><span>Published Night coverage</span><div className={styles.departmentPeople}>{groupedRoster(others,'',true)}</div></div>}
       <div className={styles.nightColumn}><span>Night contact</span>
        {showContactShift?<div data-standing-responsibility="night" className={styles.departmentPeople}>{groupedRoster(contactRows,'',true)}</div>
         :<div className={`${styles.singleStanding} ${styles.nightStanding}`}>{night}</div>}
       </div>
      </div>;
     }
     return <div className={`${styles.cell} ${styles.departmentRow}`} key={fn} data-coverage-department={fn}><span>{fn==='Activities'&&!activityLead&&!genericActivityCovered?'Activities staffing':fn}</span><div className={styles.departmentPeople}>{fn==='Activities'&&activityOwnership&&(!activityOwner?.activity&&shifts.length?<div className={styles.extra}>{activityOwnership}</div>:activityOwnership)}{fn==='Night'&&canStanding?<><div className={`${styles.singleStanding} ${styles.nightStanding}`}>{night}<small className={styles.nightNote}>Schedule not set</small></div></>:fn==='Maintenance'&&maintenanceLayout&&canStanding?maintenanceRoster(shifts):fn==='Activities'&&activityLead&&!genericActivityRole&&!shifts.length?null:groupedRoster(shifts,fn==='Activities'?'No published Activities shift':'No published assignment',fn==='Night')}</div></div>})}</div>
   </div>
   </div>
   <div className={styles.group} data-coverage-group="cleaning"><div className={styles.groupHeading}><h4>Cleaning coverage</h4>{full&&positions.length>0&&<small>{expanded?'all defined positions':staffedSlots.length+' staffed '+(staffedSlots.length===1?'position':'positions')}</small>}</div>
   {!full?<p className="policy">Full Cleaning coverage is unavailable with this roster scope. Only authorized recorded shifts are shown.</p>:!positions.length?<p className="policy">Cleaning position definitions are unavailable. Recorded published shifts remain below; no empty position is invented.</p>:null}
   {positions.length>0&&<div className={styles.cleaningGrid}>
    {staffedSlots.map(({position,shifts})=><div className={styles.cell} key={position.id} data-cleaning-position={position.id}>
     <span>{position.name}</span>{groupedRoster(shifts)}
    </div>)}
    {emptySlots.length>0&&<div className={`${styles.cell}${staffedSlots.length?' '+styles.extra:''}`}>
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
