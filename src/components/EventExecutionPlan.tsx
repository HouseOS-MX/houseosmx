'use client';
import {useState} from 'react';
import type {EventPlan,EventDepartmentWork,EventDebrief} from '@/domain/tools';
import {eventDepartments,eventPhases,measureActual,measureVariance,unresolvedDependencies} from '@/domain/event-execution-plan';

const phases={BEFORE:'Before',DURING:'During',AFTER:'After'};
const debriefLabels:Record<keyof EventDebrief,string>={worked:'What worked?',improve:'What needs improvement?',surprised:'What surprised us?',nextChange:'What should change next time?',improvementOwner:'Improvement owner',standardRevision:'Does the Standard need revision? Explain.'};
const emptyDebrief:EventDebrief={worked:'',improve:'',surprised:'',nextChange:'',improvementOwner:'',standardRevision:''};
const lines=(value:string)=>value.split('\n').map(s=>s.trim()).filter(Boolean);
export function EventExecutionPlan({plan,onChange}:{plan:EventPlan;onChange?:(plan:EventPlan)=>void}){
 const [department,setDepartment]=useState('All'),[phase,setPhase]=useState('All'),[chronological,setChronological]=useState(false);
 const [newActionId,setNewActionId]=useState<string|null>(null);
 const rows=plan.departmentWork||[],editable=Boolean(onChange);
 const addAction=()=>{
  if(!onChange)return;
  const id=crypto.randomUUID();
  // Never create an invisible row behind the current filters.
  setDepartment('All');setPhase('All');setNewActionId(id);
  onChange({...plan,departmentWork:[...rows,{id,department:'Operations',task:'',status:'OPEN',phase:'BEFORE'}]});
 };
 const changeRow=(id:string,patch:Partial<EventDepartmentWork>)=>onChange?.({...plan,departmentWork:rows.map(r=>r.id===id?{...r,...patch}:r)});
 const visible=rows.filter(r=>(department==='All'||r.department===department)&&(phase==='All'||r.phase===phase));
 if(chronological)visible.sort((a,b)=>(a.scheduledAt||'9999').localeCompare(b.scheduledAt||'9999'));
 return <section aria-label="Master execution plan" className="event-execution-plan">
  <h3>Master execution plan</h3><p>One event owner; named responsibility for each workstream and action. Times are Mexico City calendar times. Undated actions remain unscheduled.</p>
  <div className="event-plan-filters"><label>Department view<select value={department} onChange={e=>setDepartment(e.target.value)}><option>All</option>{eventDepartments.filter(d=>d!=='All').map(d=><option key={d}>{d}</option>)}</select></label><label>Phase view<select value={phase} onChange={e=>setPhase(e.target.value)}><option>All</option>{eventPhases.map(p=><option key={p} value={p}>{phases[p]}</option>)}</select></label><label><input type="checkbox" checked={chronological} onChange={e=>setChronological(e.target.checked)}/>Run of show · chronological</label></div>
  {editable&&<><button type="button" className="btn" onClick={addAction}>Add departmental action</button><p className="policy">Edit the action fields below, then save the plan using the controls above. New actions are not saved until you save the plan.</p></>}
  {!visible.length&&<p>No actions in this view. No completion or readiness is inferred.</p>}
  {visible.map(row=>{const pending=unresolvedDependencies(row,rows);return <article className="event-plan-action" key={row.id} aria-label={`Action ${row.task}`}>
   {editable?<div className="event-plan-fields">
    <label>Required outcome<input autoFocus={row.id===newActionId} placeholder="Describe the action to complete" value={row.task} onChange={e=>changeRow(row.id,{task:e.target.value})}/></label>
    <label>Department<select aria-label="Department" value={row.department} onChange={e=>changeRow(row.id,{department:e.target.value as EventDepartmentWork['department']})}>{eventDepartments.map(d=><option key={d}>{d}</option>)}</select></label>
    <label>Phase<select aria-label="Phase" value={row.phase||''} onChange={e=>changeRow(row.id,{phase:e.target.value as EventDepartmentWork['phase']||undefined})}><option value="">Not set</option>{eventPhases.map(p=><option key={p} value={p}>{phases[p]}</option>)}</select></label>
    <label>Named action owner<input value={row.owner||''} onChange={e=>changeRow(row.id,{owner:e.target.value})}/></label>
    <label>Workstream<input placeholder="Content capture, closing, suppliers…" value={row.workstream||''} onChange={e=>changeRow(row.id,{workstream:e.target.value})}/></label>
    <label>Workstream owner<input value={row.workstreamOwner||''} onChange={e=>changeRow(row.id,{workstreamOwner:e.target.value})}/></label>
    <label>Execution / handover deadline · CDMX<input type="datetime-local" value={row.scheduledAt||''} onChange={e=>changeRow(row.id,{scheduledAt:e.target.value||undefined})}/></label>
    <label>Status<select aria-label="Status" value={row.status} onChange={e=>changeRow(row.id,{status:e.target.value as EventDepartmentWork['status']})}><option>OPEN</option><option>BLOCKED</option><option>DONE</option></select></label>
    <label>Evidence / asset location<input value={row.evidence||''} onChange={e=>changeRow(row.id,{evidence:e.target.value})}/></label>
    <label>Blocker / note<input value={row.note||''} onChange={e=>changeRow(row.id,{note:e.target.value})}/></label>
    <label>Affected work / guest promise<input value={row.dependencyImpact||''} onChange={e=>changeRow(row.id,{dependencyImpact:e.target.value})}/></label>
   </div>:<><h4>{row.task}</h4><p>{row.department} · {row.phase?phases[row.phase]:'Phase not set'} · {row.status}</p><p>Action owner: {row.owner||'Unassigned'} · Workstream: {row.workstream||'Not set'} · Workstream owner: {row.workstreamOwner||'Unassigned'}</p><p>{row.scheduledAt?`${row.scheduledAt.replace('T',' ')} CDMX`:row.daysBefore!==undefined?`Legacy timing: ${row.daysBefore} days before event`:'Unscheduled'}</p><p>Evidence: {row.evidence||'Not recorded'} · {row.note}</p>{row.dependencyImpact&&<p>Affected work / promise: {row.dependencyImpact}</p>}</>}
   <div><strong>Supporting departments:</strong>{editable?eventDepartments.filter(d=>d!=='All'&&d!==row.department).map(d=><label className="event-plan-dependency" key={d}><input type="checkbox" checked={row.supportingDepartments?.includes(d)||false} onChange={e=>changeRow(row.id,{supportingDepartments:e.target.checked?[...(row.supportingDepartments||[]),d]:(row.supportingDepartments||[]).filter(v=>v!==d)})}/>{d}</label>):<p>{row.supportingDepartments?.join(', ')||'None recorded'}</p>}</div>
   <div><strong>Depends on:</strong>{editable?rows.filter(r=>r.id!==row.id).map(other=><label className="event-plan-dependency" key={other.id}><input type="checkbox" checked={row.dependencyIds?.includes(other.id)||false} onChange={e=>changeRow(row.id,{dependencyIds:e.target.checked?[...(row.dependencyIds||[]),other.id]:(row.dependencyIds||[]).filter(id=>id!==other.id)})}/>{other.task} · {other.owner||'Unassigned'} · {other.status}</label>):<p>{(row.dependencyIds||[]).map(id=>rows.find(r=>r.id===id)?.task||'Missing action').join('; ')||'None recorded'}</p>}</div>
   {pending.length>0&&<p role="status">Dependency not complete: {pending.map(id=>rows.find(r=>r.id===id)?.task||'Missing action').join('; ')}. {row.status==='DONE'?'Recorded DONE does not establish dependent readiness.':''}</p>}
   {editable&&<button type="button" className="btn" disabled={rows.some(r=>r.dependencyIds?.includes(row.id))} onClick={()=>onChange?.({...plan,departmentWork:rows.filter(r=>r.id!==row.id)})}>Remove action</button>}
  </article>})}
  {(['experienceStandards','antiStandards','decisionRules'] as const).map((key,i)=><div key={key}><h4>{['Guest experience standards','What this event must not become','Decision rules'][i]}</h4>{editable?<textarea aria-label={['Guest experience standards','What this event must not become','Decision rules'][i]} value={(plan[key]||[]).join('\n')} onChange={e=>onChange?.({...plan,[key]:lines(e.target.value)})}/>:<ul>{(plan[key]||[]).map((s,i)=><li key={i}>{s}</li>)}</ul>}</div>)}
  <h4>Targets and results</h4><p>Explicit event observations only; no automatic financial attribution. Blank actuals remain unknown. Variance is actual minus target, not a health score.</p>
  {editable&&<button type="button" className="btn" onClick={()=>onChange?.({...plan,successMeasures:[...(plan.successMeasures||[]),{id:crypto.randomUUID(),name:'New measure',unit:'',metric:'manual',explanation:''}]})}>Add success measure</button>}
  {(plan.successMeasures||[]).map(m=><div className="event-plan-fields" key={m.id}>{editable&&<label>Actual source<select value={m.metric||"manual"} onChange={e=>onChange?.({...plan,successMeasures:plan.successMeasures?.map(v=>v.id===m.id?{...v,metric:e.target.value as typeof m.metric,actual:undefined}:v)})}><option value="manual">Recorded guest / operational observation</option><option value="participants">Occurrence participants</option><option value="eventRevenue">Occurrence revenue</option><option value="participationRate">Participation % (participants / recorded guests)</option><option value="averageGuestSpend">Revenue / participant</option></select></label>}{(['name','unit','target','actual','explanation'] as const).map(key=>editable?<label key={key}>{key}<input type={key==='target'||key==='actual'?'number':'text'} readOnly={key==='actual'&&m.metric!==undefined&&m.metric!=='manual'} value={(key==='actual'?measureActual(m,plan.performance):m[key])??''} onChange={e=>onChange?.({...plan,successMeasures:plan.successMeasures?.map(v=>v.id===m.id?{...v,[key]:key==='target'||key==='actual'?e.target.value===''?undefined:Number(e.target.value):e.target.value}:v)})}/></label>:<p key={key}>{key}: {(key==='actual'?measureActual(m,plan.performance):m[key])??'Unknown'}</p>)}<p>Variance: {measureVariance(m.target,measureActual(m,plan.performance))??'Unknown'} {m.unit}</p></div>)}
  <h4>Debrief and next improvement</h4>{(Object.keys(debriefLabels) as (keyof EventDebrief)[]).map(key=><label className="event-plan-debrief" key={key}>{debriefLabels[key]}{editable?<textarea value={plan.debrief?.[key]||''} onChange={e=>onChange?.({...plan,debrief:{...emptyDebrief,...plan.debrief,[key]:e.target.value}})}/>:<p>{plan.debrief?.[key]||'Not recorded'}</p>}</label>)}
 </section>;
}
