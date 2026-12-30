'use client';
import type {ReviewIssue} from '@/domain/brief-review-types';
import React,{useState,useEffect,useRef} from 'react';
import type {CalendarEvent,EventPlan,EventDepartmentWork,EventMeasurementScope,EventPopulationBasis,EventRevenueBasis} from '@/domain/tools';
import {hasParticipationBasis,participationBasis,eventDepartments,eventPhases,labelBasis,unresolvedDependencies,updatePlanningMeasure} from '@/domain/event-execution-plan';
import {eventTeamLabel,actionTeam,eventStage,stages} from '@/domain/event-board';
import {eventOwnerRole,eventRoleLabels,resolveEventRole,type EventRoleSchedule} from '@/domain/event-role-schedule';
import {eventExecutionReadiness} from '@/domain/event-action-readiness';
import {AVERAGE_GUEST_SPEND_DEFINITION,averageGuestSpendDefinitionError} from '@/domain/event-average-guest-spend';
import {EventExecutionReadinessSummary} from '@/components/EventExecutionReadiness';

const phases={BEFORE:'Before',DURING:'During',AFTER:'After'};
export function EventPlanningTargets({plan,onChange}:{plan:EventPlan;onChange?:(plan:EventPlan)=>void}){
 const editable=Boolean(onChange),measures=plan.successMeasures||[];
 const change=(id:string,patch:Parameters<typeof updatePlanningMeasure>[1])=>onChange?.({...plan,successMeasures:measures.map(measure=>measure.id===id?updatePlanningMeasure(measure,patch):measure)});
 return <section aria-label="Event success targets" className="event-plan-targets">
  <h4>Success targets</h4><p>Define success before the event. Actual results and explanations are recorded afterward in Event Command.</p>
  {editable&&<button type="button" className="btn" onClick={()=>onChange?.({...plan,successMeasures:[...measures,{id:crypto.randomUUID(),name:'New target',unit:'',metric:'manual',measurementScope:'OCCURRENCE',actualVerification:'UNKNOWN',explanation:''}]})}>Add success target</button>}
  {!measures.length&&<p>No success targets have been defined. No result is inferred.</p>}
  {measures.map(measure=><div className="event-plan-fields" data-review-measure={measure.id} tabIndex={-1} key={measure.id}>
   {editable?<>
    <label>Target name<input value={measure.name} onChange={event=>change(measure.id,{name:event.target.value})}/></label>
    <label>Measure<select aria-label="Measure" value={measure.metric||'manual'} onChange={event=>change(measure.id,{metric:event.target.value as NonNullable<typeof measure.metric>})}><option value="manual">Manual observation</option><option value="participants">Participants</option><option value="eventRevenue">Event revenue</option><option value="participationRate">Participation rate</option><option value="averageGuestSpend">Average guest spend</option></select></label>
    {measure.metric==='averageGuestSpend'?<><p>Measurement scope: {labelBasis(measure.measurementScope||'not defined')}</p><p>Revenue numerator: {labelBasis(measure.numerator||'not defined')}</p><p>Population / denominator: {labelBasis(measure.denominator||'not defined')}</p>{averageGuestSpendDefinitionError(measure)&&<button type="button" className="btn" onClick={()=>change(measure.id,AVERAGE_GUEST_SPEND_DEFINITION)}>Use approved Average Guest Spend definition</button>}</>:measure.metric==='participationRate'?<><p>Participation rate uses unique event participants divided by guests in house.</p>{!hasParticipationBasis(measure)&&<div><p>Review this older target. Keep its value and correct the calculation, then save the brief.</p><button type="button" className="btn" onClick={()=>change(measure.id,participationBasis)}>Use guests in house</button></div>}</>:<label>Measurement scope<select aria-label="Measurement scope" value={measure.measurementScope||'OCCURRENCE'} onChange={event=>change(measure.id,{measurementScope:event.target.value as EventMeasurementScope})}><option value="OCCURRENCE">Event occurrence</option><option value="FULL_NIGHT_BAR">Full-night Bar</option><option value="EVENT_ATTRIBUTED_BAR">Event-attributed Bar</option></select></label>}
    {measure.metric==='eventRevenue'&&<label>Revenue numerator<select value={measure.numerator||''} onChange={event=>change(measure.id,{numerator:(event.target.value||undefined) as EventRevenueBasis|undefined})}><option value="">Definition required</option><option value="FULL_NIGHT_BAR_REVENUE">Full-night Bar revenue</option><option value="EVENT_ATTRIBUTED_BAR_REVENUE">Event-attributed Bar revenue</option></select></label>}
    {measure.metric==='participants'&&<label>Population / denominator<select value={measure.denominator||''} onChange={event=>change(measure.id,{denominator:(event.target.value||undefined) as EventPopulationBasis|undefined})}><option value="">Definition required</option><option value="UNIQUE_EVENT_PARTICIPANTS">Unique event participants</option><option value="AVERAGE_ATTENDANCE">Average attendance</option><option value="PEAK_ATTENDANCE">Peak attendance</option><option value="GUESTS_IN_HOUSE">Guests in house</option></select></label>}
    <label>Intended actual source<input value={measure.intendedActualSource||''} onChange={event=>change(measure.id,{intendedActualSource:event.target.value})} placeholder="Ticket scan, manual count, explicit event ledger…"/></label>
    <label>Target value<input type="number" value={measure.target??''} onChange={event=>change(measure.id,{target:event.target.value===''?undefined:Number(event.target.value)})}/></label>
    <label>Unit<input readOnly={measure.metric==='averageGuestSpend'||measure.metric==='participationRate'} value={measure.unit} onChange={event=>change(measure.id,{unit:event.target.value})}/></label>
    <label>Success threshold<input value={measure.successThreshold||''} onChange={event=>change(measure.id,{successThreshold:event.target.value})} placeholder="What counts as success?"/></label>
    <label>Planning assumptions<input value={measure.planningAssumptions||''} onChange={event=>change(measure.id,{planningAssumptions:event.target.value})} placeholder="Conditions assumed before execution"/></label>
   </>:<><p>Target: {measure.name}</p><p>Measure: {(measure.metric||'manual').replaceAll('_',' ')}</p><p>Scope: {labelBasis(measure.measurementScope||'OCCURRENCE')}</p>{measure.numerator&&<p>Revenue basis: {labelBasis(measure.numerator)}</p>}{measure.denominator&&<p>Population: {labelBasis(measure.denominator)}</p>}<p>Intended source: {measure.intendedActualSource||'Not set'}</p><p>Target value: {measure.target??'Not set'} {measure.unit}</p><p>Success threshold: {measure.successThreshold||'Not set'}</p><p>Planning assumptions: {measure.planningAssumptions||'Not set'}</p></>}
  </div>)}
 </section>;
}
export function EventExecutionPlan({event,plan,onChange,schedule,jump}:{event?:CalendarEvent;plan:EventPlan;jump?:ReviewIssue;onChange?:(plan:EventPlan)=>void;schedule?:EventRoleSchedule}){
 const [department,setDepartment]=useState('All'),[phase,setPhase]=useState('All'),[chronological,setChronological]=useState(false);
 const [newActionId,setNewActionId]=useState<string|null>(null);
 const rows=plan.departmentWork||[],editable=Boolean(onChange),readiness=eventExecutionReadiness(rows,rows);
 const section=useRef<HTMLElement>(null);
 const [destination,setDestination]=useState<ReviewIssue>();
 useEffect(()=>{
  if(!jump?.rowId)return;
  setDepartment('All');setPhase('All');setDestination(jump);
 },[jump]);
 // Wait for React to commit the now-visible rows before focusing the field.
 useEffect(()=>{
  if(!destination||department!=='All'||phase!=='All')return;
  const row=Array.from(section.current?.querySelectorAll<HTMLElement>('[data-review-action]')??[]).find(el=>el.dataset.reviewAction===destination.rowId);
  const control=row?.querySelector<HTMLElement>('[data-review-field="'+destination.target+'"]')||row||section.current;
  control?.focus({preventScroll:true});control?.scrollIntoView({block:'center'});
  setDestination(undefined);
 },[destination,department,phase]);
 const addAction=()=>{
  if(!onChange)return;
  const id=crypto.randomUUID();
  // Never create an invisible row behind the current filters.
  setDepartment('All');setPhase('All');setNewActionId(id);
  onChange({...plan,departmentWork:[...rows,{id,department:'Operations',task:'',status:'OPEN',phase:'BEFORE'}]});
 };
 const changeRow=(id:string,patch:Partial<EventDepartmentWork>)=>onChange?.({...plan,departmentWork:rows.map(r=>r.id===id?{...r,...patch}:r)});
 const visible=rows.filter(r=>(department==='All'||actionTeam(r)===eventTeamLabel(department))&&(phase==='All'||r.phase===phase));
 if(chronological)visible.sort((a,b)=>(a.scheduledAt||'9999').localeCompare(b.scheduledAt||'9999'));
 return <section tabIndex={-1} ref={section} aria-label="Master execution plan" className="event-execution-plan">
  <h3>Master execution plan</h3><p>Use a name for a fixed owner or a role such as Event Lead or Front Desk to follow the published schedule. Times are in Mexico City. Next-day work from 07:00 after closing appears in Day After.</p>
  <EventExecutionReadinessSummary readiness={readiness}/>
  {editable&&<datalist id="builder-role-list">{eventRoleLabels.map(role=><option key={role} value={role}/>)}</datalist>}
  <div className="event-plan-filters"><label>Department view<select value={department} onChange={e=>setDepartment(e.target.value)}><option>All</option>{eventDepartments.filter(d=>d!=='All').map(d=><option key={d} value={d}>{eventTeamLabel(d)}</option>)}</select></label><label>Phase view<select value={phase} onChange={e=>setPhase(e.target.value)}><option>All</option>{eventPhases.map(p=><option key={p} value={p}>{phases[p]}</option>)}</select></label><label><input type="checkbox" checked={chronological} onChange={e=>setChronological(e.target.checked)}/>Run of show · chronological</label></div>
  {editable&&<><button type="button" className="btn" data-review-add="" onClick={addAction}>Add departmental action</button><p className="policy">Edit the action fields below, then save the plan using the controls above. New actions are not saved until you save the plan.</p></>}
  {!visible.length&&<p>No actions in this view. No completion or readiness is inferred.</p>}
  {visible.map(row=>{const pending=unresolvedDependencies(row,rows);return <article className="event-plan-action" tabIndex={-1} data-review-action={row.id} key={row.id} aria-label={`Action ${row.task}`}>
   {jump?.rowId===row.id&&<button type="button" className="btn" onClick={()=>{const review=document.getElementById('brief-review');review?.focus({preventScroll:true});review?.scrollIntoView({block:'center'});}}>Back to readiness review</button>}
   {editable?<div className="event-plan-fields">
    <label>Required outcome<input autoFocus={row.id===newActionId} data-review-field="task" placeholder="Describe the action to complete" value={row.task} onChange={e=>changeRow(row.id,{task:e.target.value})}/></label>
    <label>Department<select aria-label="Department" value={row.department} onChange={e=>changeRow(row.id,{department:e.target.value as EventDepartmentWork['department']})}>{eventDepartments.map(d=><option key={d} value={d}>{eventTeamLabel(d)}</option>)}</select></label>
    <label>Day Sheet stage<select data-review-field="stage" aria-label="Day Sheet stage" value={row.stage||''} onChange={e=>changeRow(row.id,{stage:e.target.value as EventDepartmentWork['stage']||undefined,...(e.target.value==='after'?{phase:'AFTER' as const}:{})})}><option value="">From timing and phase</option><option value="prep">Preparation</option><option value="flight">Preflight</option><option value="live">Live execution</option><option value="after">Day After</option></select>{event&&<small>On Day Sheet · {stages[eventStage(event,row)]}</small>}</label>
    <label>Phase<select aria-label="Phase" value={row.phase||''} onChange={e=>changeRow(row.id,{phase:e.target.value as EventDepartmentWork['phase']||undefined})}><option value="">Not set</option>{eventPhases.map(p=><option key={p} value={p}>{phases[p]}</option>)}</select></label>
    <label>Named action owner<input data-review-field="owner" aria-label="Named action owner" list="builder-role-list" placeholder="Name or scheduled role" value={row.owner||''} onChange={e=>changeRow(row.id,{owner:e.target.value})}/>{schedule&&eventOwnerRole(row.owner)&&<small>{resolveEventRole(schedule,row.owner,row.id)}</small>}</label>
    <label><input type="checkbox" checked={row.executionRequired!==false} onChange={e=>changeRow(row.id,{executionRequired:e.target.checked,executionExclusionReason:e.target.checked?undefined:row.executionExclusionReason})}/>Required on Day Sheet</label>
    {row.executionRequired===false&&<label>Execution exclusion reason<input value={row.executionExclusionReason||''} onChange={e=>changeRow(row.id,{executionExclusionReason:e.target.value})} placeholder="Why is this approved item not executable?"/></label>}
    <label>Workstream<input placeholder="Content capture, closing, suppliers…" value={row.workstream||''} onChange={e=>changeRow(row.id,{workstream:e.target.value})}/></label>
    <label>Workstream owner<input data-review-field="workstreamOwner" aria-label="Workstream owner" list="builder-role-list" placeholder="Name or scheduled role" value={row.workstreamOwner||''} onChange={e=>changeRow(row.id,{workstreamOwner:e.target.value})}/>{schedule&&eventOwnerRole(row.workstreamOwner)&&<small>{resolveEventRole(schedule,row.workstreamOwner,row.id)}</small>}</label>
    <label>Execution / handover deadline · CDMX<input data-review-field="timing" type="datetime-local" value={row.scheduledAt||''} onChange={e=>changeRow(row.id,{scheduledAt:e.target.value||undefined})}/></label>
    <label>Status<select aria-label="Status" value={row.status} onChange={e=>changeRow(row.id,{status:e.target.value as EventDepartmentWork['status']})}><option>OPEN</option><option>BLOCKED</option><option>DONE</option></select></label>
    <label>Evidence / asset location<input value={row.evidence||''} onChange={e=>changeRow(row.id,{evidence:e.target.value})}/></label>
    <label>Blocker / note<input value={row.note||''} onChange={e=>changeRow(row.id,{note:e.target.value})}/></label>
    <label>Affected work / guest promise<input value={row.dependencyImpact||''} onChange={e=>changeRow(row.id,{dependencyImpact:e.target.value})}/></label>
   </div>:<><h4>{row.task}</h4><p>{actionTeam(row)} · {row.phase?phases[row.phase]:'Phase not set'} · {row.status}</p><p>Action owner: {schedule?resolveEventRole(schedule,row.owner,row.id):row.owner||'Unassigned'} · Workstream: {row.workstream||'Not set'} · Workstream owner: {schedule?resolveEventRole(schedule,row.workstreamOwner,row.id):row.workstreamOwner||'Unassigned'}</p><p>{row.executionRequired===false?`Excluded from Day Sheet: ${row.executionExclusionReason||'Reason not recorded'}`:'Required on Day Sheet'}</p><p>{row.scheduledAt?`${row.scheduledAt.replace('T',' ')} CDMX`:row.daysBefore!==undefined?`Legacy timing: ${row.daysBefore} days before event`:'Unscheduled'}</p><p>Evidence: {row.evidence||'Not recorded'} · {row.note}</p>{row.dependencyImpact&&<p>Affected work / guest promise: {row.dependencyImpact}</p>}</>}
   <div><strong>Supporting departments:</strong>{editable?eventDepartments.filter(d=>d!=='All'&&d!==row.department).map(d=><label className="event-plan-dependency" key={d}><input type="checkbox" checked={row.supportingDepartments?.includes(d)||false} onChange={e=>changeRow(row.id,{supportingDepartments:e.target.checked?[...(row.supportingDepartments||[]),d]:(row.supportingDepartments||[]).filter(v=>v!==d)})}/>{eventTeamLabel(d)}</label>):<p>{row.supportingDepartments?.map(eventTeamLabel).join(', ')||'None recorded'}</p>}</div>
   <div><strong>Depends on:</strong>{editable?rows.filter(r=>r.id!==row.id).map(other=><label className="event-plan-dependency" key={other.id}><input type="checkbox" checked={row.dependencyIds?.includes(other.id)||false} onChange={e=>changeRow(row.id,{dependencyIds:e.target.checked?[...(row.dependencyIds||[]),other.id]:(row.dependencyIds||[]).filter(id=>id!==other.id)})}/>{other.task} · {other.owner||'Unassigned'} · {other.status}</label>):<p>{(row.dependencyIds||[]).map(id=>rows.find(r=>r.id===id)?.task||'Missing action').join('; ')||'None recorded'}</p>}</div>
   {pending.length>0&&<p role="status">Dependency not complete: {pending.map(id=>rows.find(r=>r.id===id)?.task||'Missing action').join('; ')}. {row.status==='DONE'?'Recorded DONE does not establish dependent readiness.':''}</p>}
   {editable&&<button type="button" className="btn" disabled={rows.some(r=>r.dependencyIds?.includes(row.id))} onClick={()=>onChange?.({...plan,departmentWork:rows.filter(r=>r.id!==row.id)})}>Remove action</button>}
  </article>})}
 </section>;
}
